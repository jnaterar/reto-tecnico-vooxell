import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import { resolve } from 'node:path';
import sql from 'mssql';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSqlRecalculationWorkerRepository } from '../../packages/core/dist/server/index.js';

const ROOT_DIR = resolve(import.meta.dirname, '../..');
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(resolve(ROOT_DIR, '.env'));
  } catch {
    // Variables ya inyectadas.
  }
}

const TEST_DB = 'promociones_test_recalc_db';
const RUNTIME_USER = process.env.MSSQL_RUNTIME_USER || 'promo_runtime';
const RUNTIME_PASSWORD = process.env.MSSQL_RUNTIME_PASSWORD;
const SA_PASSWORD = process.env.MSSQL_SA_PASSWORD;
const rawHost = process.env.MSSQL_HOST || 'localhost';
const HOST = rawHost === '127.0.0.1' || rawHost === '::1' ? 'localhost' : rawHost;
const SQL_PORT = Number(process.env.MSSQL_PORT || '1433');

function splitBatches(sqlText) {
  return sqlText
    .split(/^\s*GO\s*;?\s*$/gim)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);
}

async function runBatches(pool, filePath, vars = {}) {
  let content = readFileSync(filePath, 'utf8');
  for (const [key, value] of Object.entries(vars)) {
    content = content.replaceAll(`$(${key})`, value);
  }
  for (const batch of splitBatches(content)) {
    await pool.request().batch(batch);
  }
}

async function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('No se pudo asignar puerto libre.')));
        return;
      }
      const { port } = address;
      server.close((err) => (err ? reject(err) : resolvePort(port)));
    });
  });
}

async function waitForServer(baseUrl, timeoutMs = 30000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        return;
      }
    } catch {
      // Arrancando.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Timeout esperando Next.js.');
}

async function stopProcess(proc, signal = 'SIGTERM') {
  if (!proc || proc.killed || proc.exitCode !== null) {
    return;
  }
  proc.kill(signal);
  await new Promise((resolveExit) => {
    proc.once('exit', () => resolveExit(undefined));
    setTimeout(() => {
      if (proc.exitCode === null) {
        proc.kill('SIGKILL');
      }
      resolveExit(undefined);
    }, 3000);
  });
}

function startWebProcess(port) {
  const webDir = resolve(ROOT_DIR, 'apps/web');
  const nextBin = resolve(ROOT_DIR, 'node_modules/.bin/next');
  const baseUrl = `http://127.0.0.1:${port}`;
  const proc = spawn(nextBin, ['start', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: webDir,
    env: {
      ...process.env,
      APP_ENV: 'local',
      NODE_ENV: 'production',
      MSSQL_HOST: HOST,
      MSSQL_PORT: String(SQL_PORT),
      MSSQL_DATABASE: TEST_DB,
      MSSQL_RUNTIME_USER: RUNTIME_USER,
      MSSQL_RUNTIME_PASSWORD: RUNTIME_PASSWORD,
      AUDIT_ACTOR: 'recalc-test-actor',
      ALLOWED_ORIGINS: baseUrl,
      WORKER_TOTAL_PRODUCTS: '120',
    },
    stdio: 'pipe',
  });
  return { proc, baseUrl };
}

function startWorkerProcess(extraEnv = {}) {
  const workerEntry = resolve(ROOT_DIR, 'apps/worker/dist/main.js');
  const logs = [];
  const proc = spawn(process.execPath, [workerEntry], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      APP_ENV: 'local',
      NODE_ENV: 'production',
      MSSQL_HOST: HOST,
      MSSQL_PORT: String(SQL_PORT),
      MSSQL_DATABASE: TEST_DB,
      MSSQL_RUNTIME_USER: RUNTIME_USER,
      MSSQL_RUNTIME_PASSWORD: RUNTIME_PASSWORD,
      WORKER_POLL_INTERVAL_MS: '80',
      WORKER_TICK_INTERVAL_MS: '80',
      WORKER_TOTAL_TICKS: '5',
      WORKER_TOTAL_PRODUCTS: '120',
      WORKER_FAILURE_PROBABILITY: '0',
      WORKER_HEARTBEAT_TIMEOUT_SECONDS: '2',
      WORKER_RECOVERY_INTERVAL_MS: '500',
      ...extraEnv,
    },
    stdio: 'pipe',
  });

  proc.stdout.on('data', (chunk) => logs.push(chunk.toString('utf8')));
  proc.stderr.on('data', (chunk) => logs.push(chunk.toString('utf8')));

  return { proc, getLogs: () => logs.join('') };
}

async function waitForExecutionStatus(baseUrl, id, expectedStatuses, timeoutMs = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const res = await fetch(`${baseUrl}/api/recalculations/${id}`);
    if (res.ok) {
      const body = await res.json();
      if (expectedStatuses.includes(body.status)) {
        return body;
      }
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timeout esperando estado ${expectedStatuses.join(',')} para ejecución ${id}`);
}

let saMasterPool;
let saTestPool;
let runtimePool;
let webHandle;
let httpPort;

beforeAll(async () => {
  saMasterPool = await new sql.ConnectionPool({
    server: HOST,
    port: SQL_PORT,
    user: 'sa',
    password: SA_PASSWORD,
    database: 'master',
    options: { encrypt: true, trustServerCertificate: true },
  }).connect();

  await saMasterPool.request().batch(`
    IF DB_ID(N'${TEST_DB}') IS NOT NULL
    BEGIN
      ALTER DATABASE [${TEST_DB}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
      DROP DATABASE [${TEST_DB}];
    END;
    CREATE DATABASE [${TEST_DB}];
  `);

  saTestPool = await new sql.ConnectionPool({
    server: HOST,
    port: SQL_PORT,
    user: 'sa',
    password: SA_PASSWORD,
    database: TEST_DB,
    options: { encrypt: true, trustServerCertificate: true },
  }).connect();

  await saTestPool
    .request()
    .input('runtimeUser', sql.NVarChar(128), RUNTIME_USER)
    .batch(`
      IF DATABASE_PRINCIPAL_ID(@runtimeUser) IS NULL
      BEGIN
        DECLARE @sql NVARCHAR(MAX) =
          N'CREATE USER ' + QUOTENAME(@runtimeUser) +
          N' FOR LOGIN ' + QUOTENAME(@runtimeUser) +
          N' WITH DEFAULT_SCHEMA = dbo';
        EXEC sp_executesql @sql;
      END;
    `);

  await runBatches(saTestPool, resolve(ROOT_DIR, 'sql/001-schema.sql'));
  await runBatches(saTestPool, resolve(ROOT_DIR, 'sql/002-procedures.sql'));
  await runBatches(saTestPool, resolve(ROOT_DIR, 'sql/003-seed.sql'));
  await runBatches(saTestPool, resolve(ROOT_DIR, 'sql/004-permissions.sql'), {
    RUNTIME_USER,
  });

  runtimePool = await new sql.ConnectionPool({
    server: HOST,
    port: SQL_PORT,
    user: RUNTIME_USER,
    password: RUNTIME_PASSWORD,
    database: TEST_DB,
    options: { encrypt: true, trustServerCertificate: true },
  }).connect();

  httpPort = await getFreePort();
  webHandle = startWebProcess(httpPort);
  await waitForServer(webHandle.baseUrl);
}, 60000);

afterAll(async () => {
  await stopProcess(webHandle?.proc);
  await runtimePool?.close();
  await saTestPool?.close();
  if (saMasterPool) {
    await saMasterPool.request().batch(`
      IF DB_ID(N'${TEST_DB}') IS NOT NULL
      BEGIN
        ALTER DATABASE [${TEST_DB}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
        DROP DATABASE [${TEST_DB}];
      END;
    `);
    await saMasterPool.close();
  }
});

describe('Integración HTTP y Worker real de recálculo (Etapa 5)', () => {
  it('cubre exclusión global, PENDIENTE sin worker, reclamo único, éxito, fallo, reinicio web, interrupción y fencing', async () => {
    const baseUrl = webHandle.baseUrl;

    // 0. Sin ejecución activa inicialmente
    const initialActiveRes = await fetch(`${baseUrl}/api/recalculations/active`);
    expect(initialActiveRes.status).toBe(200);
    expect(await initialActiveRes.json()).toEqual({ active: false, execution: null });

    // 1. Dos POST simultáneos -> uno 202 y uno 409 con activeExecutionId
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/recalculations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: '{}',
      }),
      fetch(`${baseUrl}/api/recalculations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: '{}',
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([202, 409]);

    const acceptedRes = r1.status === 202 ? r1 : r2;
    const conflictRes = r1.status === 409 ? r1 : r2;
    const acceptedBody = await acceptedRes.json();
    const conflictBody = await conflictRes.json();

    expect(acceptedRes.headers.get('location')).toBe(`/api/recalculations/${acceptedBody.id}`);
    expect(acceptedBody.status).toBe('PENDIENTE');
    expect(conflictBody.code).toBe('RECALCULATION_CONFLICT');
    expect(conflictBody.activeExecutionId).toBe(acceptedBody.id);

    // 2. PENDIENTE bloquea con worker apagado
    const activePending = await (await fetch(`${baseUrl}/api/recalculations/active`)).json();
    expect(activePending.active).toBe(true);
    expect(activePending.execution.id).toBe(acceptedBody.id);
    expect(activePending.execution.status).toBe('PENDIENTE');

    // 3. Arrancar worker real para completar ejecución 1 (éxito determinista)
    const worker1 = startWorkerProcess({ WORKER_FAILURE_PROBABILITY: '0' });
    const done1 = await waitForExecutionStatus(baseUrl, acceptedBody.id, ['OK', 'ERROR']);
    expect(done1.status).toBe('OK');
    expect(done1.progressPercent).toBe(100);
    expect(done1.processedProducts).toBe(120);
    expect(done1.totalProducts).toBe(120);
    expect(done1.finishedAt).not.toBeNull();
    await stopProcess(worker1.proc);

    // Verificar logs del worker1 sin secretos
    const worker1Logs = worker1.getLogs();
    expect(worker1Logs).toContain('worker.execution_completed');
    if (RUNTIME_PASSWORD) {
      expect(worker1Logs).not.toContain(RUNTIME_PASSWORD);
    }
    if (SA_PASSWORD) {
      expect(worker1Logs).not.toContain(SA_PASSWORD);
    }

    // 4. Dos reclamos simultáneos con dos tokens distintos sobre una ejecución PENDIENTE
    const start2 = await (
      await fetch(`${baseUrl}/api/recalculations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: '{}',
      })
    ).json();

    const workerRepo = createSqlRecalculationWorkerRepository(async () => runtimePool);
    const [claimA, claimB] = await Promise.all([
      workerRepo.claimNext({
        workerToken: '11111111-1111-4111-8111-111111111111',
        simulatedFailure: false,
        failureTickTarget: null,
      }),
      workerRepo.claimNext({
        workerToken: '22222222-2222-4222-8222-222222222222',
        simulatedFailure: false,
        failureTickTarget: null,
      }),
    ]);

    const claims = [claimA, claimB].filter((c) => c !== null);
    expect(claims).toHaveLength(1);
    const winner = claims[0];
    expect(winner.id).toBe(start2.id);

    // Finalizar manualmente el claim de prueba para liberar el lock global
    const finished2 = await workerRepo.finish({
      id: winner.id,
      workerToken: winner.workerToken,
      status: 'OK',
      progressPercent: 100,
      processedProducts: 120,
      message: 'Finalizado en test de reclamo concurrente.',
    });
    expect(finished2).toBe(1);

    // 5. Fallo determinista con worker real
    const start3 = await (
      await fetch(`${baseUrl}/api/recalculations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: '{}',
      })
    ).json();

    const worker2 = startWorkerProcess({
      WORKER_FAILURE_PROBABILITY: '1',
      WORKER_FAILURE_TICK: '3',
      WORKER_TOTAL_TICKS: '6',
    });
    const done3 = await waitForExecutionStatus(baseUrl, start3.id, ['OK', 'ERROR']);
    expect(done3.status).toBe('ERROR');
    expect(done3.progressPercent).toBeGreaterThan(0);
    expect(done3.progressPercent).toBeLessThan(100);
    expect(done3.processedProducts).toBeGreaterThan(0);
    expect(done3.processedProducts).toBeLessThan(120);
    await stopProcess(worker2.proc);

    // 6. Reinicio de Next no interrumpe worker
    const start4 = await (
      await fetch(`${baseUrl}/api/recalculations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: '{}',
      })
    ).json();

    const worker3 = startWorkerProcess({
      WORKER_FAILURE_PROBABILITY: '0',
      WORKER_TICK_INTERVAL_MS: '120',
      WORKER_TOTAL_TICKS: '6',
    });
    await waitForExecutionStatus(baseUrl, start4.id, ['EN_CURSO']);

    // Reiniciar Next mientras el worker está trabajando
    await stopProcess(webHandle.proc);
    webHandle = startWebProcess(httpPort);
    await waitForServer(webHandle.baseUrl);

    const done4 = await waitForExecutionStatus(webHandle.baseUrl, start4.id, ['OK', 'ERROR']);
    expect(done4.status).toBe('OK');
    expect(done4.progressPercent).toBe(100);
    await stopProcess(worker3.proc);

    // 7. Interrupción abrupta de worker (SIGKILL) + recuperación por heartbeat + fencing de token viejo
    const start5 = await (
      await fetch(`${webHandle.baseUrl}/api/recalculations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: webHandle.baseUrl },
        body: '{}',
      })
    ).json();

    const workerCrash = startWorkerProcess({
      WORKER_FAILURE_PROBABILITY: '0',
      WORKER_TICK_INTERVAL_MS: '500',
      WORKER_TOTAL_TICKS: '10',
      WORKER_HEARTBEAT_TIMEOUT_SECONDS: '1',
    });

    await waitForExecutionStatus(webHandle.baseUrl, start5.id, ['EN_CURSO']);
    const [rowBeforeKill] = (
      await runtimePool
        .request()
        .input('id', sql.Int, start5.id)
        .query('SELECT worker_token FROM dbo.recalculo_ejecucion WHERE id = @id;')
    ).recordset;
    const staleToken = String(rowBeforeKill.worker_token);

    // Matar abruptamente con SIGKILL
    await stopProcess(workerCrash.proc, 'SIGKILL');

    // Esperar a que venza heartbeat_en (> 1s)
    await new Promise((r) => setTimeout(r, 1500));

    // Arrancar nuevo worker que recupera huérfanos
    const workerRecovery = startWorkerProcess({
      WORKER_HEARTBEAT_TIMEOUT_SECONDS: '1',
    });
    const recovered5 = await waitForExecutionStatus(webHandle.baseUrl, start5.id, ['ERROR']);
    expect(recovered5.status).toBe('ERROR');
    expect(recovered5.message).toContain('latido');
    await stopProcess(workerRecovery.proc);

    // Verificar que el token viejo NO puede actualizar el registro ya recuperado
    const staleUpdateRows = await workerRepo.updateProgress({
      id: start5.id,
      workerToken: staleToken,
      progressPercent: 90,
      processedProducts: 108,
      message: 'Intento obsoleto',
    });
    expect(staleUpdateRows).toBe(0);

    const staleFinishRows = await workerRepo.finish({
      id: start5.id,
      workerToken: staleToken,
      status: 'OK',
      progressPercent: 100,
      processedProducts: 120,
      message: 'Intento obsoleto OK',
    });
    expect(staleFinishRows).toBe(0);

    const afterStale = await (
      await fetch(`${webHandle.baseUrl}/api/recalculations/${start5.id}`)
    ).json();
    expect(afterStale.status).toBe('ERROR');

    // 8. Historial y paginación ordenada por id DESC
    const listPage1 = await (
      await fetch(`${webHandle.baseUrl}/api/recalculations?page=1&pageSize=2`)
    ).json();
    expect(listPage1.total).toBe(5);
    expect(listPage1.totalPages).toBe(3);
    expect(listPage1.items).toHaveLength(2);
    expect(listPage1.items[0].id).toBe(start5.id);
    expect(listPage1.items[1].id).toBe(start4.id);

    // 9. GET /api/recalculations/:id inexistente (404)
    const notFoundRes = await fetch(`${webHandle.baseUrl}/api/recalculations/999999`);
    expect(notFoundRes.status).toBe(404);
    expect((await notFoundRes.json()).code).toBe('RECALCULATION_NOT_FOUND');
  }, 45000);
});
