import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { resolve } from 'node:path';
import sql from 'mssql';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(import.meta.dirname, '../..');
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(resolve(ROOT_DIR, '.env'));
  } catch {
    // Variables ya inyectadas.
  }
}

const TEST_DB = 'promociones_test_http_db';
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
        server.close(() => reject(new Error('No se pudo asignar un puerto libre.')));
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
      // Servidor aún arrancando.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Tiempo de espera agotado esperando el arranque HTTP de Next.js.');
}

function sendChunkedRequestWithoutContentLength(urlStr, bodyText) {
  return new Promise((resolveRes, reject) => {
    const url = new URL(urlStr);
    const req = http.request(
      {
        hostname: url.hostname,
        port: Number(url.port),
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Transfer-Encoding': 'chunked',
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolveRes({
            status: res.statusCode ?? 0,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    const half = Math.floor(bodyText.length / 2);
    req.write(bodyText.slice(0, half));
    req.write(bodyText.slice(half));
    req.end();
  });
}

function assertSanitizedError(body) {
  const serialized = JSON.stringify(body).toLowerCase();
  expect(serialized).not.toContain('stack');
  expect(serialized).not.toContain('mssql');
  expect(serialized).not.toContain('promo_runtime');
  expect(serialized).not.toContain('sp_promocion');
  if (RUNTIME_PASSWORD) {
    expect(serialized).not.toContain(RUNTIME_PASSWORD.toLowerCase());
  }
  if (SA_PASSWORD) {
    expect(serialized).not.toContain(SA_PASSWORD.toLowerCase());
  }
}

let saMasterPool;
let saTestPool;
let webProcess;
let baseUrl;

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

  const httpPort = await getFreePort();
  baseUrl = `http://127.0.0.1:${httpPort}`;
  const webDir = resolve(ROOT_DIR, 'apps/web');
  const nextBin = resolve(ROOT_DIR, 'node_modules/.bin/next');

  webProcess = spawn(nextBin, ['start', '-H', '127.0.0.1', '-p', String(httpPort)], {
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
      AUDIT_ACTOR: 'http-test-actor',
      ALLOWED_ORIGINS: baseUrl,
    },
    stdio: 'pipe',
  });

  await waitForServer(baseUrl);
}, 60000);

afterAll(async () => {
  if (webProcess && !webProcess.killed) {
    webProcess.kill('SIGTERM');
    await new Promise((resolveExit) => {
      webProcess.once('exit', () => resolveExit(undefined));
      setTimeout(() => {
        if (!webProcess.killed) {
          webProcess.kill('SIGKILL');
        }
        resolveExit(undefined);
      }, 3000);
    });
  }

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

describe('Integración HTTP real contra Next.js y SQL Server de tests', () => {
  it('cubre ciclo CRUD, round-trip decimal grande, historial, errores y seguridad HTTP', async () => {
    // 1. Creación con importes grandes (15 dígitos enteros) para validar round-trip exacto sin pérdida de precisión
    const largeAmount = '999999999999999.99';
    const largeMinPurchase = '123456789012345.67';

    const createRes = await fetch(`${baseUrl}/api/promotions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify({
        code: 'HTTP-BIG-DEC-01',
        name: 'Promo HTTP Roundtrip',
        category: 'ABARROTES',
        type: 'MONTO_FIJO',
        parameters: {
          amount: largeAmount,
          minimumPurchase: largeMinPurchase,
        },
        validFrom: '2026-07-01',
        validTo: '2026-12-31',
        isActive: true,
      }),
    });

    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(createRes.headers.get('location')).toBe(`/api/promotions/${created.id}`);
    expect(created.updatedBy).toBe('http-test-actor');
    expect(created.parameters).toEqual({
      type: 'MONTO_FIJO',
      amount: largeAmount,
      minimumPurchase: largeMinPurchase,
    });

    // 2. Lectura por ID y listado paginado
    const getRes = await fetch(`${baseUrl}/api/promotions/${created.id}`);
    expect(getRes.status).toBe(200);
    const fetched = await getRes.json();
    expect(fetched.parameters.amount).toBe(largeAmount);
    expect(fetched.parameters.minimumPurchase).toBe(largeMinPurchase);

    const listRes = await fetch(`${baseUrl}/api/promotions?page=1&pageSize=2`);
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.items).toHaveLength(2);
    expect(listBody.total).toBe(7);

    // 3. Edición exitosa y cambio de rowversion
    const updateRes = await fetch(`${baseUrl}/api/promotions/${created.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify({
        expectedVersion: created.version,
        code: 'HTTP-BIG-DEC-01',
        name: 'Promo HTTP Editada',
        category: 'ABARROTES',
        type: 'MONTO_FIJO',
        parameters: {
          amount: '50.00',
          minimumPurchase: '100.00',
        },
        validFrom: '2026-07-01',
        validTo: '2026-12-31',
        isActive: false,
      }),
    });
    expect(updateRes.status).toBe(200);
    const updated = await updateRes.json();
    expect(updated.version).not.toBe(created.version);

    // 4. Conflicto rowversion (409) usando el token antiguo
    const conflictRes = await fetch(`${baseUrl}/api/promotions/${created.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify({
        expectedVersion: created.version,
        code: 'HTTP-BIG-DEC-01',
        name: 'Intento Stale',
        category: 'ABARROTES',
        type: 'MONTO_FIJO',
        parameters: { amount: '10.00', minimumPurchase: '0' },
        validFrom: '2026-07-01',
        validTo: '2026-12-31',
        isActive: true,
      }),
    });
    expect(conflictRes.status).toBe(409);
    const conflictBody = await conflictRes.json();
    expect(conflictBody.code).toBe('VERSION_CONFLICT');
    assertSanitizedError(conflictBody);

    // 5. Código duplicado (409)
    const dupRes = await fetch(`${baseUrl}/api/promotions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        code: 'HTTP-BIG-DEC-01',
        name: 'Duplicado',
        category: 'ABARROTES',
        type: 'PRECIO_ESPECIAL',
        parameters: { price: '10.00' },
        validFrom: '2026-07-01',
        validTo: '2026-12-31',
        isActive: true,
      }),
    });
    expect(dupRes.status).toBe(409);
    const dupBody = await dupRes.json();
    expect(dupBody.code).toBe('DUPLICATE_CODE');
    assertSanitizedError(dupBody);

    // 6. Historial
    const historyRes = await fetch(`${baseUrl}/api/promotions/${created.id}/history`);
    expect(historyRes.status).toBe(200);
    const historyBody = await historyRes.json();
    expect(historyBody.total).toBe(2);
    expect(historyBody.items[0].operation).toBe('ACTUALIZAR');
    expect(historyBody.items[1].operation).toBe('CREAR');

    // 7. Inválido (400)
    const invalidRes = await fetch(`${baseUrl}/api/promotions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ code: '' }),
    });
    expect(invalidRes.status).toBe(400);
    const invalidBody = await invalidRes.json();
    expect(invalidBody.code).toBe('VALIDATION_ERROR');
    assertSanitizedError(invalidBody);

    // 8. Inexistente (404)
    const notFoundRes = await fetch(`${baseUrl}/api/promotions/999999`);
    expect(notFoundRes.status).toBe(404);
    const notFoundBody = await notFoundRes.json();
    expect(notFoundBody.code).toBe('PROMOTION_NOT_FOUND');
    assertSanitizedError(notFoundBody);

    // 9. Origen no autorizado (403)
    const badOriginRes = await fetch(`${baseUrl}/api/promotions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://atacante.example',
      },
      body: JSON.stringify({}),
    });
    expect(badOriginRes.status).toBe(403);
    const badOriginBody = await badOriginRes.json();
    expect(badOriginBody.code).toBe('FORBIDDEN_ORIGIN');
    assertSanitizedError(badOriginBody);

    const parsedBase = new URL(baseUrl);
    for (const invalidOriginHeaders of [
      { Origin: 'null' },
      { Origin: 'malformed-origin' },
      { Origin: `https://${parsedBase.host}` },
      { Origin: `${parsedBase.protocol}//${parsedBase.hostname}:1` },
      { Origin: `https://${parsedBase.host}`, 'X-Forwarded-Proto': 'https' },
      { Origin: 'http://0.0.0.0:3000' },
    ]) {
      const negOriginRes = await fetch(`${baseUrl}/api/promotions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...invalidOriginHeaders,
        },
        body: JSON.stringify({}),
      });
      expect(negOriginRes.status).toBe(403);
      const negOriginBody = await negOriginRes.json();
      expect(negOriginBody.code).toBe('FORBIDDEN_ORIGIN');
      assertSanitizedError(negOriginBody);
    }

    // 10. Content-Type inválido (415)
    const badCtRes = await fetch(`${baseUrl}/api/promotions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        Origin: baseUrl,
      },
      body: 'texto',
    });
    expect(badCtRes.status).toBe(415);
    const badCtBody = await badCtRes.json();
    expect(badCtBody.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    assertSanitizedError(badCtBody);

    // 11. Límite real de body (> 32 KiB) sin Content-Length declarado (Transfer-Encoding: chunked)
    const oversizedPayload = JSON.stringify({
      code: 'OVER',
      name: 'x'.repeat(40 * 1024),
    });
    const oversizedRes = await sendChunkedRequestWithoutContentLength(
      `${baseUrl}/api/promotions`,
      oversizedPayload,
    );
    expect(oversizedRes.status).toBe(413);
    const oversizedBody = JSON.parse(oversizedRes.text);
    expect(oversizedBody.code).toBe('PAYLOAD_TOO_LARGE');
    assertSanitizedError(oversizedBody);
  }, 30000);
});
