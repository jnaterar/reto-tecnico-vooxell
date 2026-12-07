import { spawn } from 'node:child_process';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { resolve } from 'node:path';
import sql from 'mssql';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(import.meta.dirname, '../..');
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(resolve(ROOT_DIR, '.env'));
  } catch {
    // Variables ya inyectadas.
  }
}

const TEST_DB = 'promociones_test_standalone_db';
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
        reject(new Error('No se pudo obtener un puerto libre.'));
        return;
      }
      const { port } = address;
      server.close(() => resolvePort(port));
    });
  });
}

async function waitForHttpHealth(baseUrl, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const status = await new Promise((resolveStatus, reject) => {
        const req = http.get(`${baseUrl}/api/health`, (res) => {
          res.resume();
          resolveStatus(res.statusCode ?? 0);
        });
        req.on('error', reject);
      });
      if (status === 200) {
        return;
      }
    } catch {
      // Servidor aún arrancando.
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`El servidor standalone no respondió en ${baseUrl} dentro de ${timeoutMs}ms.`);
}

async function stopProcess(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) {
    return;
  }
  proc.kill('SIGTERM');
  await new Promise((resolveExit) => {
    const timer = setTimeout(() => {
      if (proc.exitCode === null) {
        proc.kill('SIGKILL');
      }
      resolveExit();
    }, 3000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolveExit();
    });
  });
}

describe('Etapa 8 — Standalone en navegador y ejecución normal (~60s) del worker', () => {
  let saPool;
  let standaloneProc;
  let workerProc;
  let browser;
  let baseUrl = '';

  beforeAll(async () => {
    if (!SA_PASSWORD || !RUNTIME_PASSWORD) {
      throw new Error('Faltan MSSQL_SA_PASSWORD o MSSQL_RUNTIME_PASSWORD en .env');
    }

    const standaloneServer = resolve(ROOT_DIR, 'apps/web/.next/standalone/apps/web/server.js');
    if (!existsSync(standaloneServer)) {
      throw new Error('Falta build standalone. Ejecuta npm run build antes de test:standalone.');
    }

    // Copiar assets estáticos requeridos por Next standalone
    const staticSrc = resolve(ROOT_DIR, 'apps/web/.next/static');
    const staticDst = resolve(ROOT_DIR, 'apps/web/.next/standalone/apps/web/.next/static');
    cpSync(staticSrc, staticDst, { recursive: true, force: true });

    // Verificar ausencia de .env dentro del artefacto standalone
    expect(existsSync(resolve(ROOT_DIR, 'apps/web/.next/standalone/.env'))).toBe(false);
    expect(existsSync(resolve(ROOT_DIR, 'apps/web/.next/standalone/apps/web/.env'))).toBe(false);

    saPool = await new sql.ConnectionPool({
      server: HOST,
      port: SQL_PORT,
      database: 'master',
      user: 'sa',
      password: SA_PASSWORD,
      options: { encrypt: true, trustServerCertificate: true },
    }).connect();

    await saPool.request().batch(`
      IF DB_ID(N'${TEST_DB}') IS NOT NULL
      BEGIN
        ALTER DATABASE [${TEST_DB}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
        DROP DATABASE [${TEST_DB}];
      END;
      CREATE DATABASE [${TEST_DB}];
    `);

    const dbPool = await new sql.ConnectionPool({
      server: HOST,
      port: SQL_PORT,
      database: TEST_DB,
      user: 'sa',
      password: SA_PASSWORD,
      options: { encrypt: true, trustServerCertificate: true },
    }).connect();

    try {
      await dbPool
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
      await runBatches(dbPool, resolve(ROOT_DIR, 'sql/001-schema.sql'), { DB_NAME: TEST_DB });
      await runBatches(dbPool, resolve(ROOT_DIR, 'sql/002-procedures.sql'), { DB_NAME: TEST_DB });
      await runBatches(dbPool, resolve(ROOT_DIR, 'sql/003-seed.sql'), { DB_NAME: TEST_DB });
      await runBatches(dbPool, resolve(ROOT_DIR, 'sql/004-permissions.sql'), {
        DB_NAME: TEST_DB,
        RUNTIME_USER,
        RUNTIME_PASSWORD,
      });
    } finally {
      await dbPool.close();
    }

    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;

    standaloneProc = spawn('node', [standaloneServer], {
      cwd: resolve(ROOT_DIR, 'apps/web/.next/standalone/apps/web'),
      env: {
        ...process.env,
        HOSTNAME: '127.0.0.1',
        PORT: String(port),
        APP_ENV: 'local',
        NODE_ENV: 'production',
        MSSQL_HOST: HOST,
        MSSQL_PORT: String(SQL_PORT),
        MSSQL_DATABASE: TEST_DB,
        MSSQL_RUNTIME_USER: RUNTIME_USER,
        MSSQL_RUNTIME_PASSWORD: RUNTIME_PASSWORD,
        AUDIT_ACTOR: 'e2e-standalone-actor',
        ALLOWED_ORIGINS: baseUrl,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    await waitForHttpHealth(baseUrl, 30_000);
    browser = await chromium.launch({ headless: true });
  }, 60_000);

  afterAll(async () => {
    if (browser) {
      await browser.close();
    }
    await stopProcess(workerProc);
    await stopProcess(standaloneProc);
    if (saPool) {
      await saPool.request().batch(`
        IF DB_ID(N'${TEST_DB}') IS NOT NULL
        BEGIN
          ALTER DATABASE [${TEST_DB}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
          DROP DATABASE [${TEST_DB}];
        END;
      `);
      await saPool.close();
    }
  }, 30_000);

  it('sirve rutas, CSS y ejecuta un recálculo completo con duración normal (~60s) sin overrides de ticks', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    // Verificar rutas y CSS en servidor standalone
    await page.goto(`${baseUrl}/promotions`, { waitUntil: 'networkidle' });
    expect(await page.getByRole('heading', { name: 'Promociones' }).isVisible()).toBe(true);
    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgColor).toBe('rgb(244, 249, 255)');

    // Worker con tiempos predeterminados (30 ticks x 2000ms = ~60s), solo fallo desactivado en test
    workerProc = spawn('node', [resolve(ROOT_DIR, 'apps/worker/dist/main.js')], {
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
        WORKER_FAILURE_PROBABILITY: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    await page.goto(`${baseUrl}/recalculations`, { waitUntil: 'networkidle' });
    const startedWall = Date.now();
    await page.getByRole('button', { name: 'Iniciar recálculo' }).click();
    await page.getByRole('button', { name: 'Confirmar e iniciar' }).click();
    await page.getByRole('progressbar').waitFor({ state: 'visible' });

    await page.waitForFunction(
      () => document.body.innerText.includes('Completado (N° '),
      undefined,
      { timeout: 90_000 },
    );
    const finishedWall = Date.now();
    const observedMs = finishedWall - startedWall;

    console.info(
      `[NORMAL-60S] inicio=${new Date(startedWall).toISOString()} fin=${new Date(finishedWall).toISOString()} duracionMs=${observedMs}`,
    );

    // Con 30 ticks x 2s, la duración observada debe estar en rango ~55s..75s
    expect(observedMs).toBeGreaterThanOrEqual(55_000);
    expect(observedMs).toBeLessThanOrEqual(85_000);

    await context.close();
  }, 105_000);
});
