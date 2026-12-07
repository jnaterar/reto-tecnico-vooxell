import { randomUUID } from 'node:crypto';
import {
  loadEnvIfPresent,
  loadRuntimeConfig,
  loadSqlConfig,
  loadWorkerConfig,
} from '@promotion-console/core/config';
import {
  closeSqlPool,
  createSqlRecalculationWorkerRepository,
  getSqlPool,
  runWorkerSingleCycle,
  type Clock,
  type RandomSource,
  type WorkerLogger,
} from '@promotion-console/core/server';

function createSystemClock(): Clock {
  return {
    now: () => new Date(),
    sleep: (ms: number, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new Error('aborted'));
          return;
        }
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        const onAbort = (): void => {
          clearTimeout(timer);
          reject(new Error('aborted'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
      }),
  };
}

function createLogger(): WorkerLogger {
  const write = (
    level: 'info' | 'warn' | 'error',
    event: string,
    data?: Record<string, unknown>,
  ) => {
    const payload = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      event,
      ...(data ?? {}),
    });
    if (level === 'error') {
      console.error(payload);
    } else if (level === 'warn') {
      console.warn(payload);
    } else {
      console.info(payload);
    }
  };

  return {
    info: (event, data) => write('info', event, data),
    warn: (event, data) => write('warn', event, data),
    error: (event, data) => write('error', event, data),
  };
}

async function main(): Promise<void> {
  loadEnvIfPresent();
  const runtimeConfig = loadRuntimeConfig();
  const sqlConfig = loadSqlConfig();
  const workerConfig = loadWorkerConfig();
  const logger = createLogger();
  const clock = createSystemClock();
  const random: RandomSource = { next: () => Math.random() };
  const workerToken = randomUUID().toUpperCase();

  const abortController = new AbortController();
  const handleShutdown = (signalName: string): void => {
    logger.info('worker.shutdown_signal', { signal: signalName });
    abortController.abort();
  };

  process.on('SIGINT', () => handleShutdown('SIGINT'));
  process.on('SIGTERM', () => handleShutdown('SIGTERM'));

  const repo = createSqlRecalculationWorkerRepository(() => getSqlPool(sqlConfig));

  logger.info('worker.started', {
    appEnv: runtimeConfig.appEnv,
    nodeEnv: runtimeConfig.nodeEnv,
    pollIntervalMs: workerConfig.pollIntervalMs,
    tickIntervalMs: workerConfig.tickIntervalMs,
    totalTicks: workerConfig.totalTicks,
    heartbeatTimeoutSeconds: workerConfig.heartbeatTimeoutSeconds,
  });

  // Recuperación inicial al arrancar antes del primer sondeo.
  try {
    const initialRecovered = await repo.recoverOrphans(workerConfig.heartbeatTimeoutSeconds);
    if (initialRecovered > 0) {
      logger.warn('worker.initial_orphans_recovered', { recoveredOrphans: initialRecovered });
    }
  } catch {
    logger.error('worker.initial_recovery_failed');
  }

  let consecutiveErrors = 0;

  while (!abortController.signal.aborted) {
    try {
      const cycle = await runWorkerSingleCycle(
        repo,
        workerConfig,
        workerToken,
        clock,
        random,
        logger,
        abortController.signal,
      );
      consecutiveErrors = 0;

      if (cycle.outcome === 'idle' && !abortController.signal.aborted) {
        await clock
          .sleep(workerConfig.pollIntervalMs, abortController.signal)
          .catch(() => undefined);
      }
    } catch {
      if (abortController.signal.aborted) {
        break;
      }
      consecutiveErrors += 1;
      const backoffMs = Math.min(10_000, workerConfig.pollIntervalMs * consecutiveErrors);
      logger.error('worker.cycle_sql_error', {
        consecutiveErrors,
        retryInMs: backoffMs,
      });
      await clock.sleep(backoffMs, abortController.signal).catch(() => undefined);
    }
  }

  await closeSqlPool().catch(() => undefined);
  logger.info('worker.stopped');
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.name : 'UnknownError';
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: 'error',
      event: 'worker.fatal',
      errorName: message,
    }),
  );
  process.exitCode = 1;
});
