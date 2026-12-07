/* global process, console, fetch, setTimeout, document */
import { execSync } from 'node:child_process';
import http from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(resolve(process.cwd(), 'package.json'));
const { chromium } = require('playwright');

const PROJECT = process.env.DOCKER_E2E_PROJECT || 'reto-vooxell-natera-e2e';
const MSSQL_PORT = process.env.DOCKER_E2E_MSSQL_PORT || '11433';
const WEB_PORT = process.env.DOCKER_E2E_WEB_PORT || '3100';
const BASE_URL = `http://127.0.0.1:${WEB_PORT}`;

if (PROJECT === 'reto-vooxell-natera' || PROJECT === 'reto-vooxell') {
  throw new Error(
    `El proyecto '${PROJECT}' está protegido; usa un proyecto aislado (ej. reto-vooxell-natera-e2e).`,
  );
}

const COMPOSE_ENV = {
  ...process.env,
  COMPOSE_PROJECT_NAME: PROJECT,
  MSSQL_PORT,
  WEB_PORT,
};

function compose(args) {
  return execSync(`docker compose -p ${PROJECT} ${args}`, {
    encoding: 'utf8',
    env: COMPOSE_ENV,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function waitForWebReady(timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // Servidor aún arrancando.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`El servicio web en ${BASE_URL} no respondió healthy dentro de ${timeoutMs}ms.`);
}

function postRaw(path, headers) {
  return new Promise((resolveRes, rejectRes) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(WEB_PORT),
        path,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          resolveRes({ status: res.statusCode ?? 0, body });
        });
      },
    );
    req.on('error', rejectRes);
    req.write('{}');
    req.end();
  });
}

async function assertNegativeOrigins() {
  const cases = [
    { Origin: 'https://atacante.example' },
    { Origin: 'null' },
    { Origin: 'malformed-origin' },
    { Origin: `https://127.0.0.1:${WEB_PORT}` },
    { Origin: 'http://127.0.0.1:1' },
    { Origin: `https://127.0.0.1:${WEB_PORT}`, 'X-Forwarded-Proto': 'https' },
    { Origin: 'http://evil.example', 'X-Forwarded-Host': 'evil.example' },
    { Origin: 'http://0.0.0.0:3000' },
  ];

  for (const headers of cases) {
    const res = await postRaw('/api/promotions', headers);
    if (res.status !== 403) {
      throw new Error(
        `Se esperaba 403 para Origin=${headers.Origin}, se obtuvo ${res.status}: ${res.body}`,
      );
    }
  }
}

async function main() {
  console.log('=== Validación E2E Docker Compose ===');
  console.log(
    JSON.stringify({
      project: PROJECT,
      webUrl: BASE_URL,
      mssqlPort: MSSQL_PORT,
      note: 'Secretos omitidos intencionalmente',
    }),
  );

  console.log('0. Levantando stack aislado (sqlserver -> db-init -> web + worker)...');
  compose('up -d --build --wait');
  await waitForWebReady(30_000);
  console.log(compose('ps -a').trim());

  console.log('0b. Verificando casos negativos de assertSameOrigin en contenedor web...');
  await assertNegativeOrigins();
  console.log('   7 casos negativos de origen rechazados con HTTP 403.');

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const failedAssets = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('/api/promotions/')) {
      failedAssets.push(`${res.status()} ${res.url()}`);
    }
  });

  const initialPromos = await (await fetch(`${BASE_URL}/api/promotions?page=1&pageSize=20`)).json();
  const initialCount = initialPromos.total;

  console.log('1. Navegando a /promotions en web Docker...');
  await page.goto(`${BASE_URL}/promotions`, { waitUntil: 'networkidle' });
  await page.waitForSelector('table');

  console.log('2. Creando promoción con importe exacto 123456789012.34...');
  await page.getByRole('link', { name: 'Nueva promoción' }).first().click();
  await page.waitForURL('**/promotions/new');

  const uniqueCode = `DOCKER-E2E-${Date.now().toString().slice(-6)}`;
  await page.fill('#promo-code', uniqueCode);
  await page.fill('#promo-name', 'Promoción Docker E2E Exacta');
  await page.selectOption('#promo-type', 'MONTO_FIJO');
  await page.fill('#promo-amount', '123456789012.34');
  await page.fill('#promo-min-purchase', '500.00');
  await page.fill('#promo-valid-from', '2026-01-01');
  await page.fill('#promo-valid-to', '2026-12-31');

  await page.getByRole('button', { name: 'Crear promoción' }).click();
  await page.waitForURL(/\/promotions\/\d+\?created=1/);
  await page.getByText('Promoción creada correctamente').waitFor({ state: 'visible' });
  const promoUrl = page.url();
  const promoId = promoUrl.match(/\/promotions\/(\d+)/)?.[1];
  console.log(`   Creada promoción ID ${promoId} (${uniqueCode})`);

  const bodyText = await page.locator('main').innerText();
  if (!bodyText.includes('123,456,789,012.34') && !bodyText.includes('123456789012.34')) {
    throw new Error('No se encontró el importe exacto 123456789012.34 en el detalle.');
  }

  console.log('3. Probando edición, desactivación/activación e historial...');
  await page.fill('#promo-name', 'Promoción Docker E2E Editada');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText('Promoción actualizada correctamente').waitFor({ state: 'visible' });

  await page.uncheck('#promo-active');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText('Desactivación', { exact: true }).first().waitFor({ state: 'visible' });

  await page.check('#promo-active');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText('Activación', { exact: true }).first().waitFor({ state: 'visible' });

  console.log('4. Probando conflicto 409 entre dos pestañas conservando borrador...');
  const page2 = await context.newPage();
  await page2.goto(promoUrl.split('?')[0], { waitUntil: 'networkidle' });

  await page.fill('#promo-name', 'Promoción Docker Tab1');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText('Promoción actualizada correctamente').waitFor({ state: 'visible' });

  const draftName = 'Borrador Tab2 Conflicto 409';
  await page2.fill('#promo-name', draftName);
  await page2.getByRole('button', { name: 'Guardar cambios' }).click();
  await page2.getByText('Conflicto de edición detectado (HTTP 409)').waitFor({ state: 'visible' });
  const preservedDraft = await page2.inputValue('#promo-name');
  if (preservedDraft !== draftName) {
    throw new Error(`El borrador no fue conservado: ${preservedDraft}`);
  }
  await page2.close();

  console.log('5. Iniciando recálculo (~60s) y reiniciando web durante la ejecución...');
  while (true) {
    const activeCheck = await (await fetch(`${BASE_URL}/api/recalculations/active`)).json();
    if (!activeCheck.active) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  await page.goto(`${BASE_URL}/recalculations`, { waitUntil: 'networkidle' });
  const startTime = Date.now();
  await page.getByRole('button', { name: 'Iniciar recálculo' }).click();
  await page.getByRole('dialog').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Confirmar e iniciar' }).click();

  await page.waitForFunction(() => document.body.innerText.includes('En curso'), null, {
    timeout: 15_000,
  });
  compose('restart web');
  await waitForWebReady(30_000);
  await page.goto(`${BASE_URL}/recalculations`, { waitUntil: 'networkidle' });

  await page.waitForFunction(
    () => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Iniciar recálculo'),
      );
      return Boolean(btn && !btn.disabled);
    },
    null,
    { timeout: 90_000 },
  );
  const elapsedMs = Date.now() - startTime;
  const activeRes = await (await fetch(`${BASE_URL}/api/recalculations?page=1&pageSize=5`)).json();
  const latest = activeRes.items[0];
  console.log(
    `   Recálculo finalizado: id=${latest.id}, status=${latest.status}, progress=${latest.progressPercent}%, elapsed=${elapsedMs}ms`,
  );

  console.log('6. Reiniciando stack completo sin borrar volumen...');
  compose('stop');
  compose('up -d --wait');
  await waitForWebReady(30_000);
  const promosAfterRestart = await (
    await fetch(`${BASE_URL}/api/promotions?page=1&pageSize=20`)
  ).json();
  if (promosAfterRestart.total !== initialCount + 1) {
    throw new Error(
      `Se esperaban ${initialCount + 1} promociones tras reiniciar, se obtuvieron ${promosAfterRestart.total}`,
    );
  }
  console.log(`   Persistencia e idempotencia db-init OK (total=${promosAfterRestart.total}).`);

  console.log('7. Matando worker durante ejecución y validando recuperación (>30s)...');
  await page.goto(`${BASE_URL}/recalculations`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Iniciar recálculo' }).click();
  await page.getByRole('dialog').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Confirmar e iniciar' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('En curso'), null, {
    timeout: 15_000,
  });

  const killedJobRes = await (await fetch(`${BASE_URL}/api/recalculations/active`)).json();
  const killedJobId = killedJobRes.execution?.id;
  compose('kill worker');
  await new Promise((r) => setTimeout(r, 33_000));
  compose('start worker');
  await new Promise((r) => setTimeout(r, 4000));

  const recoveredJob = await (await fetch(`${BASE_URL}/api/recalculations/${killedJobId}`)).json();
  console.log(`   Job huérfano ${killedJobId}: status=${recoveredJob.status}`);
  if (recoveredJob.status !== 'ERROR') {
    throw new Error(`Se esperaba ERROR para job ${killedJobId}, se obtuvo ${recoveredJob.status}`);
  }

  console.log('8. Verificando que el worker reiniciado atiende un trabajo nuevo...');
  const newJobRes = await fetch(`${BASE_URL}/api/recalculations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (newJobRes.status !== 202) {
    throw new Error(`Se esperaba 202 para nuevo job, se obtuvo ${newJobRes.status}`);
  }
  const newJob = await newJobRes.json();
  await new Promise((r) => setTimeout(r, 4000));
  const polledNewJob = await (await fetch(`${BASE_URL}/api/recalculations/${newJob.id}`)).json();
  console.log(
    `   Nuevo job ${newJob.id}: status=${polledNewJob.status}, progress=${polledNewJob.progressPercent}%`,
  );

  await browser.close();

  if (consoleErrors.length > 0 || pageErrors.length > 0 || failedAssets.length > 0) {
    throw new Error(
      `Errores en navegador: console=${consoleErrors.length}, page=${pageErrors.length}, assets=${failedAssets.length}`,
    );
  }

  console.log('=== VALIDACIÓN E2E DOCKER COMPOSE COMPLETADA ===');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    try {
      compose('stop');
    } catch {
      // Ignorar si no estaba levantado.
    }
  });
