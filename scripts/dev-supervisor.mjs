/* global process, console, setTimeout */
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const READY_MARKER = '/tmp/packages-ready';
const LOCK_HASH_FILE = '/app/node_modules/.dev-lock-hash';

function log(prefix, message) {
  console.log(`[${prefix}] ${message}`);
}

function logError(prefix, message) {
  console.error(`[${prefix}] ${message}`);
}

function cleanDirectoryContents(dirPath) {
  if (!existsSync(dirPath)) {
    mkdirSync(dirPath, { recursive: true });
    return;
  }
  for (const entry of readdirSync(dirPath)) {
    rmSync(join(dirPath, entry), { recursive: true, force: true });
  }
}

function runSyncOrFail(prefix, command, args, cwd = '/app') {
  log(prefix, `Ejecutando: ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(
      `Comando falló con código ${result.status ?? 'desconocido'}: ${command} ${args.join(' ')}`,
    );
  }
}

function syncDependenciesIfNeeded() {
  const lockPath = resolve('/app/package-lock.json');
  if (!existsSync(lockPath)) {
    throw new Error('No se encontró /app/package-lock.json.');
  }
  const currentHash = createHash('sha256').update(readFileSync(lockPath)).digest('hex');
  const previousHash = existsSync(LOCK_HASH_FILE)
    ? readFileSync(LOCK_HASH_FILE, 'utf8').trim()
    : '';

  if (currentHash === previousHash) {
    log('deps', 'Dependencias sincronizadas con package-lock.json.');
    return;
  }

  log('deps', 'Se detectaron cambios en package-lock.json; ejecutando npm ci en el volumen...');
  runSyncOrFail('deps', 'npm', ['ci', '--no-audit', '--no-fund']);
  writeFileSync(LOCK_HASH_FILE, currentHash, 'utf8');
  log('deps', 'Dependencias actualizadas.');
}

function prefixStream(stream, prefix, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        target.write(`[${prefix}] ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`[${prefix}] ${buffer}\n`);
    }
  });
}

function supervise(specs, onShutdown) {
  const children = new Map();
  let shuttingDown = false;
  let exitCode = 0;

  const stopAll = (signal = 'SIGTERM') => {
    if (shuttingDown) return;
    shuttingDown = true;
    onShutdown?.();

    for (const child of children.values()) {
      if (child.exitCode === null && !child.killed) {
        child.kill(signal);
      }
    }

    const forceTimer = setTimeout(() => {
      for (const child of children.values()) {
        if (child.exitCode === null && !child.killed) {
          child.kill('SIGKILL');
        }
      }
      process.exit(exitCode);
    }, 10_000);
    forceTimer.unref();
  };

  process.on('SIGTERM', () => {
    log('supervisor', 'Recibido SIGTERM, deteniendo procesos...');
    stopAll('SIGTERM');
  });

  process.on('SIGINT', () => {
    log('supervisor', 'Recibido SIGINT, deteniendo procesos...');
    stopAll('SIGINT');
  });

  for (const spec of specs) {
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd ?? '/app',
      env: { ...process.env, ...(spec.env ?? {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.set(spec.name, child);

    if (child.stdout) prefixStream(child.stdout, spec.name, process.stdout);
    if (child.stderr) prefixStream(child.stderr, spec.name, process.stderr);

    child.on('exit', (code, signal) => {
      if (!shuttingDown) {
        exitCode = code && code !== 0 ? code : 1;
        logError(
          'supervisor',
          `El proceso '${spec.name}' terminó inesperadamente (code=${code ?? 'null'}, signal=${signal ?? 'null'}).`,
        );
        stopAll('SIGTERM');
      }
      const allExited = Array.from(children.values()).every(
        (c) => c.exitCode !== null || c.signalCode !== null,
      );
      if (allExited) {
        process.exit(exitCode);
      }
    });
  }
}

function runPackagesMode() {
  rmSync(READY_MARKER, { force: true });
  syncDependenciesIfNeeded();

  log('packages', 'Limpiando contenido previo de dist sin eliminar puntos de montaje...');
  cleanDirectoryContents('/app/packages/core/dist');
  cleanDirectoryContents('/app/packages/ui-kit/dist');

  runSyncOrFail('packages', 'npm', ['run', 'build:packages']);
  writeFileSync(READY_MARKER, new Date().toISOString(), 'utf8');
  log('packages', 'Compilación inicial completada. Iniciando watchers...');

  supervise(
    [
      {
        name: 'core:tsc',
        command: 'npm',
        args: ['--workspace=@promotion-console/core', 'run', 'dev:watch'],
      },
      {
        name: 'ui-kit:vite',
        command: 'npm',
        args: ['--workspace=@promotion-console/ui-kit', 'run', 'dev:watch:vite'],
      },
      {
        name: 'ui-kit:tsc',
        command: 'npm',
        args: ['--workspace=@promotion-console/ui-kit', 'run', 'dev:watch:tsc'],
      },
    ],
    () => rmSync(READY_MARKER, { force: true }),
  );
}

function runWorkerMode() {
  log('worker', 'Limpiando contenido previo de apps/worker/dist...');
  cleanDirectoryContents('/app/apps/worker/dist');

  runSyncOrFail('worker', 'npm', ['--workspace=@promotion-console/worker', 'run', 'build']);
  log('worker', 'Compilación inicial del worker lista. Iniciando tsc --watch y node --watch...');

  supervise([
    {
      name: 'worker:tsc',
      command: 'npm',
      args: ['--workspace=@promotion-console/worker', 'run', 'dev:watch'],
    },
    {
      name: 'worker:run',
      command: 'node',
      args: ['--watch', 'dist/main.js'],
      cwd: '/app/apps/worker',
    },
  ]);
}

const mode = process.argv[2];
if (mode === 'packages') {
  runPackagesMode();
} else if (mode === 'worker') {
  runWorkerMode();
} else {
  console.error('Uso: node scripts/dev-supervisor.mjs <packages|worker>');
  process.exit(1);
}
