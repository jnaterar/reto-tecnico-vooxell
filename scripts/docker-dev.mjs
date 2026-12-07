/* global process, console */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const COMPOSE_FILES = ['-f', 'docker-compose.yml', '-f', 'docker-compose.dev.yml'];
const WAIT_TIMEOUT_SECONDS = '180';

function runCompose(args) {
  const result = spawnSync('docker', ['compose', ...COMPOSE_FILES, ...args], {
    stdio: 'inherit',
    env: process.env,
  });
  return result.status ?? 1;
}

const action = process.argv[2];
const extraArgs = process.argv.slice(3);

if (action === 'up') {
  if (!existsSync(resolve(process.cwd(), '.env'))) {
    console.error(
      'ERROR: No existe .env en la raíz del proyecto. Copia .env.example a .env y define las contraseñas.',
    );
    process.exit(1);
  }
  console.log(
    '[dev:up] Levantando entorno de desarrollo en Docker (esperando readiness, máx. 180s)...',
  );
  const status = runCompose([
    'up',
    '-d',
    '--build',
    '--wait',
    '--wait-timeout',
    WAIT_TIMEOUT_SECONDS,
    ...extraArgs,
  ]);
  if (status !== 0) {
    console.error(
      '[dev:up] El entorno no quedó listo dentro del tiempo límite o un servicio falló.',
    );
    console.error(
      '[dev:up] Revisa el estado con `npm run dev:status` y los logs con `npm run dev:logs`.',
    );
    process.exit(status);
  }
  console.log('[dev:up] Entorno listo en http://127.0.0.1:3000 (o WEB_PORT configurado).');
} else if (action === 'stop') {
  process.exit(runCompose(['stop', ...extraArgs]));
} else if (action === 'status') {
  process.exit(runCompose(['ps', '-a', ...extraArgs]));
} else if (action === 'logs') {
  process.exit(runCompose(['logs', '-f', '--tail=100', ...extraArgs]));
} else if (action === 'db-init') {
  process.exit(runCompose(['run', '--rm', 'db-init', ...extraArgs]));
} else {
  console.error('Uso: node scripts/docker-dev.mjs <up|stop|status|logs|db-init>');
  process.exit(1);
}
