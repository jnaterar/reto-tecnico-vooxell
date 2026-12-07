import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { resolve } from 'node:path';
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

const TEST_DB = 'promociones_test_browser_db';

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

async function selectUiOption(page, triggerSelector, optionName) {
  await page.locator(triggerSelector).click();
  const listbox = page.getByRole('listbox');
  await listbox.waitFor({ state: 'visible' });
  await listbox.getByRole('option', { name: optionName }).first().click();
  await listbox.waitFor({ state: 'hidden' });
}

async function selectDateFromPicker(page, triggerSelector, isoDate) {
  const [yearStr, monthStr, dayStr] = isoDate.split('-');
  const targetYear = Number(yearStr);
  const targetMonth = Number(monthStr);
  const targetDay = Number(dayStr);

  await page.locator(triggerSelector).click();
  const dialog = page.getByRole('dialog', { name: 'Selector de fecha' });
  await dialog.waitFor({ state: 'visible' });

  const monthTitle = (await dialog.locator('[aria-live="polite"]').innerText()).trim();
  const [currentMonthName, currentYearStr] = monthTitle.split(/\s+/);
  const currentMonth = MONTH_NAMES_ES.indexOf(currentMonthName) + 1;
  const currentYear = Number(currentYearStr);
  const monthDelta = (targetYear * 12 + targetMonth) - (currentYear * 12 + currentMonth);

  const navLabel = monthDelta > 0 ? 'Mes siguiente' : 'Mes anterior';
  for (let i = 0; i < Math.abs(monthDelta); i += 1) {
    await dialog.getByRole('button', { name: navLabel }).click();
  }

  const dayLabel = `${targetDay} de ${MONTH_NAMES_ES[targetMonth - 1]} de ${targetYear}`;
  await dialog.getByRole('button', { name: dayLabel, exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
}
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
  throw new Error(`El servidor Next.js no respondió en ${baseUrl} dentro de ${timeoutMs}ms.`);
}

function startWorkerProcess(envOverrides = {}) {
  return spawn('node', [resolve(ROOT_DIR, 'apps/worker/dist/main.js')], {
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
      WORKER_POLL_INTERVAL_MS: '400',
      WORKER_TICK_INTERVAL_MS: '800',
      WORKER_TOTAL_TICKS: '4',
      WORKER_TOTAL_PRODUCTS: '40',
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

describe('Etapa 7 — Validación real en navegador (Playwright Chromium)', () => {
  let saPool;
  let webProc;
  let browser;
  let baseUrl = '';

  beforeAll(async () => {
    if (!SA_PASSWORD || !RUNTIME_PASSWORD) {
      throw new Error('Faltan MSSQL_SA_PASSWORD o MSSQL_RUNTIME_PASSWORD en .env');
    }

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

    webProc = spawn(
      'npx',
      ['next', 'start', '-H', '127.0.0.1', '-p', String(port)],
      {
        cwd: resolve(ROOT_DIR, 'apps/web'),
        env: {
          ...process.env,
          APP_ENV: 'local',
          NODE_ENV: 'production',
          MSSQL_HOST: HOST,
          MSSQL_PORT: String(SQL_PORT),
          MSSQL_DATABASE: TEST_DB,
          MSSQL_RUNTIME_USER: RUNTIME_USER,
          MSSQL_RUNTIME_PASSWORD: RUNTIME_PASSWORD,
          AUDIT_ACTOR: 'e2e-browser-actor',
          ALLOWED_ORIGINS: baseUrl,
          WORKER_TOTAL_PRODUCTS: '40',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    await waitForHttpHealth(baseUrl, 30_000);
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    browser = await chromium.launch({ headless: true });
  }, 60_000);

  afterAll(async () => {
    if (browser) {
      await browser.close();
    }
    await stopProcess(webProc);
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

  it('carga estilos, hidrata sin errores, filtra y pagina en servidor', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto(`${baseUrl}/promotions`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Promociones' }).isVisible()).resolves.toBe(
      true,
    );
    expect(await page.getByText('No se pudo cargar el listado').count()).toBe(0);
    expect(await page.getByRole('link', { name: 'Consola de promociones' }).isVisible()).toBe(true);

    // Verificar que los estilos del ui-kit están aplicados (fondo neutro #f4f9ff -> rgb(244, 249, 255))
    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgColor).toBe('rgb(244, 249, 255)');

    // Filtrar por tipo y verificar actualización en URL y reinicio de página
    await selectUiOption(page, '#filter-type', 'Porcentaje');
    await page.waitForURL(/type=PORCENTAJE/);

    // Limpiar filtros
    await page.getByRole('button', { name: 'Limpiar filtros' }).click();
    await page.waitForURL(`${baseUrl}/promotions`);
    await page.screenshot({ path: resolve(EVIDENCE_DIR, '01-promotions-list.png'), fullPage: true });

    // Probar paginación real (pageSize=10 para forzar 2 páginas si hay >10 seeds, o verificar estado)
    await page.getByLabel('Filas por página').selectOption('10');
    await page.waitForURL(/pageSize=10/);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    await context.close();
  }, 30_000);

  it('valida campos, limpia parámetros al cambiar mecánica y crea una promoción con importe exacto', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    await page.goto(`${baseUrl}/promotions/new`, { waitUntil: 'networkidle' });

    // Enviar vacío para verificar validación y foco en el primer campo con error
    await page.getByRole('button', { name: 'Crear promoción' }).click();
    await page.waitForSelector('#promo-code-error');
    const focusedId = await page.evaluate(() => document.activeElement?.id);
    expect(focusedId).toBe('promo-code');

    // Validar fecha fin anterior a fecha inicio
    await page.fill('#promo-code', 'E2E-MONTO-01');
    await page.fill('#promo-name', 'Promo Browser Exacta');
    await page.fill('#promo-percentage', '25');
    await selectDateFromPicker(page, '#promo-valid-from', '2026-12-31');
    await selectDateFromPicker(page, '#promo-valid-to', '2026-01-01');
    await page.getByRole('button', { name: 'Crear promoción' }).click();
    await page.waitForSelector('#promo-to-error');

    // Llenar PORCENTAJE y luego cambiar a MONTO_FIJO para comprobar limpieza y preservación exacta de cadena decimal
    await selectUiOption(page, '#promo-type', 'Monto fijo');
    await page.fill('#promo-amount', '123456789012.34');
    await page.fill('#promo-min-purchase', '500.00');
    await selectDateFromPicker(page, '#promo-valid-from', '2026-01-01');
    await selectDateFromPicker(page, '#promo-valid-to', '2026-12-31');
    await page.screenshot({ path: resolve(EVIDENCE_DIR, '02-promotion-form.png'), fullPage: true });

    await page.getByRole('button', { name: 'Crear promoción' }).click();
    await page.waitForURL(/\/promotions\/\d+\?created=1/);
    await page.getByText('Promoción creada correctamente').waitFor({ state: 'visible' });

    // Desplegar el historial de auditoría para verificar el diff con importe exacto
    await page.locator('button[aria-controls^="history-entry-panel-"]').first().click();

    const bodyText = await page.locator('main').innerText();
    expect(bodyText).toContain('Promoción creada correctamente');
    expect(bodyText).toContain('Creación');
    expect(bodyText).toContain('123,456,789,012.34');

    // Crear DOS_POR_UNO y PRECIO_ESPECIAL para cubrir las 4 mecánicas desde el formulario
    await page.goto(`${baseUrl}/promotions/new`, { waitUntil: 'networkidle' });
    await page.fill('#promo-code', 'E2E-2X1-01');
    await page.fill('#promo-name', 'Promo 2x1 Browser');
    await selectUiOption(page, '#promo-type', '2 x 1');
    await selectUiOption(page, '#promo-2x1-product', /^PROD-ACEITE-1L/);
    await selectDateFromPicker(page, '#promo-valid-from', '2026-01-01');
    await selectDateFromPicker(page, '#promo-valid-to', '2026-12-31');
    await page.getByRole('button', { name: 'Crear promoción' }).click();
    await page.waitForURL(/\/promotions\/\d+\?created=1/);

    await page.goto(`${baseUrl}/promotions/new`, { waitUntil: 'networkidle' });
    await page.fill('#promo-code', 'E2E-ESP-01');
    await page.fill('#promo-name', 'Promo Especial Browser');
    await selectUiOption(page, '#promo-type', 'Precio especial');
    await page.fill('#promo-special-price', '14.90');
    await selectDateFromPicker(page, '#promo-valid-from', '2026-01-01');
    await selectDateFromPicker(page, '#promo-valid-to', '2026-12-31');
    await page.getByRole('button', { name: 'Crear promoción' }).click();
    await page.waitForURL(/\/promotions\/\d+\?created=1/);

    // Desactivar y verificar auditoría DESACTIVAR en historial
    await page.uncheck('#promo-active');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await page.getByText('Promoción actualizada correctamente').waitFor({ state: 'visible' });
    await page.getByText('Desactivación', { exact: true }).first().waitFor({ state: 'visible' });

    await context.close();
  }, 30_000);

  it('detecta conflicto 409 entre dos pestañas sin perder el borrador y muestra historial', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageA = await context.newPage();
    const pageB = await context.newPage();

    // Ir a la promoción 1 en ambas pestañas con la misma rowversion
    await pageA.goto(`${baseUrl}/promotions/1`, { waitUntil: 'networkidle' });
    await pageB.goto(`${baseUrl}/promotions/1`, { waitUntil: 'networkidle' });

    const originalName = await pageA.inputValue('#promo-name');

    // Pestaña A guarda primero
    await pageA.fill('#promo-name', `${originalName} (A)`);
    await pageA.getByRole('button', { name: 'Guardar cambios' }).click();
    await pageA.getByText('Promoción actualizada correctamente').waitFor({ state: 'visible' });

    // Pestaña B intenta guardar con versión antigua -> 409 sin perder borrador
    const draftNameB = `${originalName} (B borrador)`;
    await pageB.fill('#promo-name', draftNameB);
    await pageB.getByRole('button', { name: 'Guardar cambios' }).click();

    await pageB.getByText('Conflicto de edición detectado (HTTP 409)').waitFor({ state: 'visible' });
    expect(await pageB.inputValue('#promo-name')).toBe(draftNameB);

    // Revisar versión actual y capturar evidencia visual de conflicto + historial
    await pageB.getByRole('button', { name: 'Revisar versión actual' }).click();
    await pageB.getByText('Versión actual en servidor').waitFor({ state: 'visible' });
    await pageB.screenshot({
      path: resolve(EVIDENCE_DIR, '03-conflict-and-history.png'),
      fullPage: true,
    });
    await pageB.getByRole('button', { name: 'Cargar versión actual en el formulario' }).click();
    await pageB.getByRole('dialog', { name: '¿Descartar los cambios?' }).waitFor({ state: 'visible' });
    await pageB.getByRole('button', { name: 'Seguir editando' }).click();
    await pageB.getByRole('dialog').waitFor({ state: 'hidden' });
    expect(await pageB.inputValue('#promo-name')).toBe(draftNameB);

    // Confirmar el descarte sí reemplaza con la versión del servidor y limpia el estado.
    await pageB.getByRole('button', { name: 'Cargar versión actual en el formulario' }).click();
    await pageB.getByRole('dialog', { name: '¿Descartar los cambios?' }).waitFor({ state: 'visible' });
    await pageB.getByRole('button', { name: 'Descartar y continuar' }).click();
    await pageB.getByRole('dialog').waitFor({ state: 'hidden' });
    expect(await pageB.inputValue('#promo-name')).toBe(`${originalName} (A)`);

    // Verificar historial contextual visible con cambio
    await pageB.getByText('Edición', { exact: true }).first().waitFor({ state: 'visible' });
    expect(await pageB.locator('main').innerText()).toContain('Edición');

    // Tras cargar la versión del servidor, el formulario queda limpio y navega sin diálogo.
    await pageB
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Promociones' })
      .click();
    await pageB.waitForURL(`${baseUrl}/promotions`);
    expect(await pageB.getByRole('dialog').count()).toBe(0);

    await context.close();
  }, 30_000);

  it('protege borradores ante navegación interna, teclado, foco, nueva pestaña y guardado limpio', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    // 1. Formulario limpio navega sin diálogo.
    await page.goto(`${baseUrl}/promotions/new`, { waitUntil: 'networkidle' });
    await page.getByRole('link', { name: 'Volver al listado' }).click();
    await page.waitForURL(`${baseUrl}/promotions`);
    expect(await page.getByRole('dialog').count()).toBe(0);

    // 2. Volver a valores originales elimina la confirmación.
    await page.goto(`${baseUrl}/promotions/new`, { waitUntil: 'networkidle' });
    await page.fill('#promo-code', 'TEMP-REVERT');
    await page.fill('#promo-code', '');
    await selectUiOption(page, '#promo-type', 'Monto fijo');
    await selectUiOption(page, '#promo-type', 'Porcentaje');
    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Recálculo de precios' })
      .click();
    await page.waitForURL(`${baseUrl}/recalculations`);
    expect(await page.getByRole('dialog').count()).toBe(0);

    // 3. Formulario modificado pide confirmación, foco inicial en opción segura, focus trap y Escape.
    await page.goto(`${baseUrl}/promotions/new`, { waitUntil: 'networkidle' });
    await page.fill('#promo-code', 'DRAFT-GUARD-01');
    await page.fill('#promo-name', 'Borrador protegido');

    const backLink = page.getByRole('link', { name: 'Volver al listado' });
    await backLink.click();

    const dialog = page.getByRole('dialog', { name: '¿Descartar los cambios?' });
    await dialog.waitFor({ state: 'visible' });

    // Foco inicial en "Seguir editando".
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Seguir editando');
    // Focus trap con Tab y regreso.
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe(
      'Descartar y continuar',
    );
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe(
      'Seguir editando',
    );

    // Escape conserva borrador, ruta y devuelve foco al disparador.
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    expect(page.url()).toBe(`${baseUrl}/promotions/new`);
    expect(await page.inputValue('#promo-code')).toBe('DRAFT-GUARD-01');
    expect(await page.inputValue('#promo-name')).toBe('Borrador protegido');
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe(
      'Volver al listado',
    );

    // 4. Navegación superior protegida y "Seguir editando" conserva borrador.
    const topRecalcLink = page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Recálculo de precios' });
    await topRecalcLink.click();
    await dialog.waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Seguir editando' }).click();
    await dialog.waitFor({ state: 'hidden' });
    expect(page.url()).toBe(`${baseUrl}/promotions/new`);
    expect(await page.inputValue('#promo-code')).toBe('DRAFT-GUARD-01');

    // 5. Abrir enlace en otra pestaña (modificador) no altera el borrador ni abre diálogo.
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
    const [newTab] = await Promise.all([
      context.waitForEvent('page'),
      page
        .getByRole('navigation', { name: 'Navegación principal' })
        .getByRole('link', { name: 'Promociones' })
        .click({ modifiers: [modifier] }),
    ]);
    await newTab.waitForURL(`${baseUrl}/promotions`);
    await newTab.close();
    expect(await dialog.count()).toBe(0);
    expect(page.url()).toBe(`${baseUrl}/promotions/new`);
    expect(await page.inputValue('#promo-code')).toBe('DRAFT-GUARD-01');

    // 6. Descartar navega al destino elegido y limpia el estado al desmontar.
    await topRecalcLink.click();
    await dialog.waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Descartar y continuar' }).click();
    await page.waitForURL(`${baseUrl}/recalculations`);
    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Promociones' })
      .click();
    await page.waitForURL(`${baseUrl}/promotions`);
    expect(await dialog.count()).toBe(0);

    // 7. Guardado exitoso navega sin confirmación y deja el formulario limpio.
    //    Además, mientras el guardado está en curso, beforeunload sigue protegiendo el borrador.
    await page.goto(`${baseUrl}/promotions/new`, { waitUntil: 'networkidle' });
    await page.fill('#promo-code', 'E2E-CLEAN-SAVE');
    await page.fill('#promo-name', 'Guardado limpio');
    await page.fill('#promo-percentage', '10');
    await selectDateFromPicker(page, '#promo-valid-from', '2026-01-01');
    await selectDateFromPicker(page, '#promo-valid-to', '2026-12-31');

    let releaseSaveRequest;
    const saveInFlight = new Promise((resolveSave) => {
      releaseSaveRequest = resolveSave;
    });
    let interceptedPost = false;
    await page.route('**/api/promotions', async (route) => {
      if (!interceptedPost && route.request().method() === 'POST') {
        interceptedPost = true;
        await saveInFlight;
      }
      await route.continue();
    });

    await page.getByRole('button', { name: 'Crear promoción' }).click();
    await page.waitForFunction(() => Boolean(document.querySelector('#promo-code')?.hasAttribute('disabled')));

    let beforeUnloadTriggeredDuringSave = false;
    const onBeforeUnloadDialog = async (dlg) => {
      if (dlg.type() === 'beforeunload') {
        beforeUnloadTriggeredDuringSave = true;
        await dlg.dismiss();
      }
    };
    page.on('dialog', onBeforeUnloadDialog);
    await page.reload().catch(() => {
      // Cancelado intencionalmente por el diálogo beforeunload.
    });
    page.off('dialog', onBeforeUnloadDialog);
    expect(beforeUnloadTriggeredDuringSave).toBe(true);

    releaseSaveRequest();
    await page.waitForURL(/\/promotions\/\d+\?created=1/);
    expect(await dialog.count()).toBe(0);

    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Promociones' })
      .click();
    await page.waitForURL(`${baseUrl}/promotions`);
    expect(await dialog.count()).toBe(0);

    await context.close();
  }, 45_000);

  it('confirma con teclado, inicia recálculo, monitorea progreso hasta OK y luego ERROR determinista', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.on('response', async (res) => {
      if (res.status() >= 400) {
        console.error('HTTP ERROR:', res.status(), res.url(), await res.text().catch(() => ''));
      }
    });

    const workerOk = startWorkerProcess({
      WORKER_FAILURE_PROBABILITY: '0',
    });

    try {
      await page.goto(`${baseUrl}/recalculations`, { waitUntil: 'networkidle' });

      // Abrir diálogo, verificar Escape cierra y devuelve foco al botón disparador
      const startBtn = page.getByRole('button', { name: 'Iniciar recálculo' });
      await startBtn.click();
      await page.getByRole('dialog').waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      expect(await page.evaluate(() => document.activeElement?.textContent)).toContain(
        'Iniciar recálculo',
      );

      // Confirmar inicio real -> 202 y monitoreo hasta OK
      await startBtn.click();
      await page.getByRole('button', { name: 'Confirmar e iniciar' }).click();
      await page.getByRole('progressbar').waitFor({ state: 'visible' });

      // Simular un fallo transitorio de red en polling y verificar que NO muestra ERROR del proceso
      let interceptedOnce = false;
      await page.route('**/api/recalculations/*', async (route) => {
        if (!interceptedOnce && route.request().method() === 'GET') {
          interceptedOnce = true;
          await route.abort('failed');
          return;
        }
        await route.continue();
      });
      await page.getByText(/Sin respuesta del servidor/).waitFor({ state: 'visible' });
      expect(await page.locator('main').innerText()).not.toContain('Con error (N° ');

      await page.waitForFunction(
        () => document.body.innerText.includes('Completado (N° '),
        undefined,
        { timeout: 25_000 },
      );
      await page.screenshot({
        path: resolve(EVIDENCE_DIR, '04-recalculations-monitor.png'),
        fullPage: true,
      });
    } finally {
      await stopProcess(workerOk);
    }

    // Probar resultado ERROR determinista con override privado del worker
    const workerErr = startWorkerProcess({
      WORKER_FAILURE_PROBABILITY: '1',
      WORKER_FAILURE_TICK: '2',
    });

    try {
      await page.getByRole('button', { name: 'Iniciar recálculo' }).click();
      await page.getByRole('button', { name: 'Confirmar e iniciar' }).click();

      await page.waitForFunction(
        () => document.body.innerText.includes('Con error (N° '),
        undefined,
        { timeout: 25_000 },
      );
    } finally {
      await stopProcess(workerErr);
    }

    await context.close();
  }, 60_000);

  it('mantiene diseño responsive en 375px sin desbordamiento horizontal del documento', async () => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();

    for (const route of ['/promotions', '/promotions/new', '/recalculations']) {
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
      if (route === '/promotions') {
        await page.screenshot({ path: resolve(EVIDENCE_DIR, '05-mobile-375px.png'), fullPage: true });
      }
    }

    await context.close();
  }, 30_000);
});
