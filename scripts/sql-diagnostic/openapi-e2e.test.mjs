import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { resolve } from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import sql from 'mssql';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(import.meta.dirname, '../..');
const EVIDENCE_DIR = resolve(ROOT_DIR, 'docs/evidence');
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(resolve(ROOT_DIR, '.env'));
  } catch {
    // Variables ya inyectadas.
  }
}

const TEST_DB = 'promociones_test_openapi_db';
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
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`El servidor Next.js no respondió en ${baseUrl} dentro de ${timeoutMs}ms.`);
}

function startStandaloneWeb(port, envOverrides = {}) {
  return spawn('node', [resolve(ROOT_DIR, 'apps/web/.next/standalone/apps/web/server.js')], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      APP_ENV: 'local',
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: String(port),
      MSSQL_HOST: HOST,
      MSSQL_PORT: String(SQL_PORT),
      MSSQL_DATABASE: TEST_DB,
      MSSQL_RUNTIME_USER: RUNTIME_USER,
      MSSQL_RUNTIME_PASSWORD: RUNTIME_PASSWORD,
      AUDIT_ACTOR: 'openapi-e2e-actor',
      ...envOverrides,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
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

describe('OpenAPI & Swagger UI E2E (Chromium + DB aislada + standalone)', () => {
  let saPool;
  let webProc;
  let baseUrl;
  let browser;

  beforeAll(async () => {
    if (!SA_PASSWORD || !RUNTIME_PASSWORD) {
      throw new Error('Faltan MSSQL_SA_PASSWORD o MSSQL_RUNTIME_PASSWORD en .env.');
    }
    mkdirSync(EVIDENCE_DIR, { recursive: true });

    saPool = await new sql.ConnectionPool({
      server: HOST,
      port: SQL_PORT,
      database: 'master',
      user: 'sa',
      password: SA_PASSWORD,
      options: { encrypt: true, trustServerCertificate: true },
    }).connect();

    await saPool.request().batch(`
      IF DB_ID('${TEST_DB}') IS NOT NULL
      BEGIN
        ALTER DATABASE [${TEST_DB}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
        DROP DATABASE [${TEST_DB}];
      END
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
              N'CREATE USER ' + QUOTENAME(@runtimeUser) + N' FOR LOGIN ' + QUOTENAME(@runtimeUser);
            EXEC(@sql);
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

    const staticSrc = resolve(ROOT_DIR, 'apps/web/.next/static');
    const staticDest = resolve(ROOT_DIR, 'apps/web/.next/standalone/apps/web/.next/static');
    if (existsSync(staticSrc)) {
      cpSync(staticSrc, staticDest, { recursive: true, force: true });
    }

    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    webProc = startStandaloneWeb(port);
    await waitForHttpHealth(baseUrl);

    browser = await chromium.launch({ headless: true });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await stopProcess(webProc);
    if (saPool) {
      await saPool.request().batch(`
        IF DB_ID('${TEST_DB}') IS NOT NULL
        BEGIN
          ALTER DATABASE [${TEST_DB}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
          DROP DATABASE [${TEST_DB}];
        END
      `);
      await saPool.close();
    }
  });

  it('carga /api-docs y la especificación en Chromium sin errores ni recursos externos, y conserva diseño responsive', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const externalRequests = [];
    const writeRequestsOnLoad = [];
    const failedResponses = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith(baseUrl) && !url.startsWith('data:') && !url.startsWith('blob:')) {
        externalRequests.push(url);
      }
      if (req.method() !== 'GET' && req.method() !== 'HEAD') {
        writeRequestsOnLoad.push(`${req.method()} ${url}`);
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto(`${baseUrl}/api-docs`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.swagger-ui .opblock-tag', { timeout: 15_000 });

    const warningTrigger = page.getByRole('button', { name: 'Entorno de pruebas locales' });
    expect(await warningTrigger.isVisible()).toBe(true);
    await warningTrigger.click();
    const warningVisible = await page
      .getByText('Las operaciones POST y PUT modifican datos reales de esta base.')
      .isVisible();
    expect(warningVisible).toBe(true);

    const tagTexts = await page.locator('.swagger-ui .opblock-tag').allInnerTexts();
    expect(tagTexts.some((t) => t.includes('Promociones'))).toBe(true);
    expect(tagTexts.some((t) => t.includes('Recálculos'))).toBe(true);
    expect(tagTexts.some((t) => t.includes('Catálogo'))).toBe(true);
    expect(tagTexts.some((t) => t.includes('Salud'))).toBe(true);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(writeRequestsOnLoad).toEqual([]);
    expect(failedResponses).toEqual([]);

    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(desktopOverflow).toBe(false);
    await page.screenshot({ path: resolve(EVIDENCE_DIR, 'openapi-desktop.png'), fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(mobileOverflow).toBe(false);
    await page.screenshot({ path: resolve(EVIDENCE_DIR, 'openapi-mobile.png'), fullPage: true });

    await context.close();
  }, 45_000);

  it('ejecuta GET real, escritura controlada con importe exacto, manejo de 409 y mantiene origin-guard', async () => {
    const specRes = await fetch(`${baseUrl}/api/docs/openapi.json`);
    expect(specRes.status).toBe(200);
    const spec = await specRes.json();

    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
    for (const [name, schema] of Object.entries(spec.components.schemas)) {
      ajv.addSchema({ $id: `#/components/schemas/${name}`, ...schema }, `#/components/schemas/${name}`);
    }

    const listRes = await fetch(`${baseUrl}/api/promotions`);
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(ajv.getSchema('#/components/schemas/PaginatedPromotionList')?.(listBody)).toBe(true);

    const createRes = await fetch(`${baseUrl}/api/promotions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify({
        code: 'OPENAPI-EXACTO-01',
        name: 'Prueba OpenAPI importe exacto',
        category: 'ABARROTES',
        productCode: null,
        type: 'MONTO_FIJO',
        parameters: {
          amount: '123456789012.34',
          minimumPurchase: '500.00',
        },
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        isActive: true,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(ajv.getSchema('#/components/schemas/PromotionDto')?.(created)).toBe(true);
    expect(created.parameters.amount).toBe('123456789012.34');

    const getRes = await fetch(`${baseUrl}/api/promotions/${created.id}`);
    expect(getRes.status).toBe(200);
    const fetched = await getRes.json();
    expect(fetched.parameters.amount).toBe('123456789012.34');

    const validUpdateRes = await fetch(`${baseUrl}/api/promotions/${created.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify({
        expectedVersion: created.version,
        code: 'OPENAPI-EXACTO-01',
        name: 'Prueba OpenAPI actualizada',
        category: 'ABARROTES',
        productCode: null,
        type: 'MONTO_FIJO',
        parameters: {
          amount: '123456789012.34',
          minimumPurchase: '500.00',
        },
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        isActive: true,
      }),
    });
    expect(validUpdateRes.status).toBe(200);

    const staleUpdateRes = await fetch(`${baseUrl}/api/promotions/${created.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify({
        expectedVersion: created.version,
        code: 'OPENAPI-EXACTO-01',
        name: 'Intento con versión obsoleta',
        category: 'ABARROTES',
        productCode: null,
        type: 'MONTO_FIJO',
        parameters: {
          amount: '123456789012.34',
          minimumPurchase: '500.00',
        },
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        isActive: true,
      }),
    });
    expect(staleUpdateRes.status).toBe(409);
    const conflictBody = await staleUpdateRes.json();
    expect(conflictBody.code).toBe('VERSION_CONFLICT');
    expect(ajv.getSchema('#/components/schemas/ApiErrorPayload')?.(conflictBody)).toBe(true);

    const evilOriginRes = await fetch(`${baseUrl}/api/promotions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ code: 'X' }),
    });
    expect(evilOriginRes.status).toBe(403);
    const forbiddenBody = await evilOriginRes.json();
    expect(forbiddenBody.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('bloquea /api-docs, /api/docs/openapi.json y assets cuando APP_ENV=qa sin ENABLE_API_DOCS', async () => {
    const qaPort = await getFreePort();
    const qaBaseUrl = `http://127.0.0.1:${qaPort}`;
    const qaProc = startStandaloneWeb(qaPort, { APP_ENV: 'qa', ENABLE_API_DOCS: '' });

    try {
      await waitForHttpHealth(qaBaseUrl);

      const healthRes = await fetch(`${qaBaseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      const healthBody = await healthRes.json();
      expect(healthBody.appEnv).toBe('qa');

      const docsPageRes = await fetch(`${qaBaseUrl}/api-docs`);
      expect(docsPageRes.status).toBe(404);

      const specRes = await fetch(`${qaBaseUrl}/api/docs/openapi.json`);
      expect(specRes.status).toBe(404);

      const assetRes = await fetch(`${qaBaseUrl}/api/docs/assets/swagger-ui.css`);
      expect(assetRes.status).toBe(404);
    } finally {
      await stopProcess(qaProc);
    }
  }, 30_000);
});
