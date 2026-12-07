import type { WorkerConfig } from '../../config/index.js';
import type {
  ClaimedRecalculation,
  Clock,
  RandomSource,
  RecalculationWorkerRepository,
} from './ports.js';

export interface WorkerLogger {
  info(event: string, data?: Record<string, unknown>): void;
  warn(event: string, data?: Record<string, unknown>): void;
  error(event: string, data?: Record<string, unknown>): void;
}

export interface WorkerCycleResult {
  readonly recoveredOrphans: number;
  readonly claimedId: number | null;
  readonly outcome: 'idle' | 'completed' | 'failed_simulated' | 'fenced' | 'aborted' | 'sql_error';
}

export function createFailurePlan(
  config: Pick<WorkerConfig, 'totalTicks' | 'failureProbability' | 'failureTickOverride'>,
  random: RandomSource,
): { readonly simulatedFailure: boolean; readonly failureTickTarget: number | null } {
  const maxFailTick = Math.max(1, config.totalTicks - 1);

  if (config.failureTickOverride !== null) {
    const clampedTick = Math.min(Math.max(1, config.failureTickOverride), maxFailTick);
    return {
      simulatedFailure: true,
      failureTickTarget: clampedTick,
    };
  }

  if (config.failureProbability <= 0) {
    return { simulatedFailure: false, failureTickTarget: null };
  }

  const shouldFail = config.failureProbability >= 1 || random.next() < config.failureProbability;
  if (!shouldFail) {
    return { simulatedFailure: false, failureTickTarget: null };
  }

  // Asegurar avance visible antes del fallo simulado.
  const minFailTick = Math.min(maxFailTick, Math.max(2, Math.floor(config.totalTicks * 0.25)));
  const span = Math.max(1, maxFailTick - minFailTick + 1);
  const chosenTick = minFailTick + Math.floor(random.next() * span);

  return {
    simulatedFailure: true,
    failureTickTarget: Math.min(chosenTick, maxFailTick),
  };
}

async function withBoundedRetry<T>(
  operation: () => Promise<T>,
  maxRetries: number,
  clock: Clock,
  signal?: AbortSignal,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error: unknown) {
      attempt += 1;
      if (attempt >= maxRetries || signal?.aborted) {
        throw error;
      }
      const backoffMs = Math.min(2000, 200 * 2 ** (attempt - 1));
      await clock.sleep(backoffMs, signal);
    }
  }
}

export async function processClaimedExecution(
  repo: RecalculationWorkerRepository,
  claimed: ClaimedRecalculation,
  config: WorkerConfig,
  clock: Clock,
  logger: WorkerLogger,
  signal?: AbortSignal,
): Promise<'completed' | 'failed_simulated' | 'fenced' | 'aborted' | 'sql_error'> {
  let lastProgress = claimed.progressPercent;
  let lastProcessed = claimed.processedProducts;

  for (let tick = 1; tick <= config.totalTicks; tick += 1) {
    if (signal?.aborted) {
      return 'aborted';
    }

    try {
      await clock.sleep(config.tickIntervalMs, signal);
    } catch {
      return 'aborted';
    }

    if (signal?.aborted) {
      return 'aborted';
    }

    const rawProgress = Math.min(100, Math.round((tick / config.totalTicks) * 100));
    const rawProcessed = Math.min(
      claimed.totalProducts,
      Math.round((tick / config.totalTicks) * claimed.totalProducts),
    );

    const progressPercent = Math.max(lastProgress, rawProgress);
    const processedProducts = Math.min(
      claimed.totalProducts,
      Math.max(lastProcessed, rawProcessed),
    );
    lastProgress = progressPercent;
    lastProcessed = processedProducts;

    const shouldFailNow =
      claimed.simulatedFailure &&
      claimed.failureTickTarget !== null &&
      tick >= claimed.failureTickTarget;

    if (shouldFailNow) {
      try {
        const rows = await withBoundedRetry(
          () =>
            repo.finish({
              id: claimed.id,
              workerToken: claimed.workerToken,
              status: 'ERROR',
              progressPercent,
              processedProducts,
              message: `Error simulado en el recálculo de precios (lote ${tick}/${config.totalTicks}).`,
            }),
          config.maxSqlRetries,
          clock,
          signal,
        );
        if (rows === 0) {
          logger.warn('worker.fenced', { executionId: claimed.id, phase: 'finish_error' });
          return 'fenced';
        }
        logger.info('worker.execution_failed_simulated', {
          executionId: claimed.id,
          progressPercent,
          processedProducts,
        });
        return 'failed_simulated';
      } catch {
        logger.error('worker.sql_finish_error', { executionId: claimed.id });
        return 'sql_error';
      }
    }

    if (tick === config.totalTicks) {
      try {
        const rows = await withBoundedRetry(
          () =>
            repo.finish({
              id: claimed.id,
              workerToken: claimed.workerToken,
              status: 'OK',
              progressPercent: 100,
              processedProducts: claimed.totalProducts,
              message: 'Recálculo de precios completado correctamente.',
            }),
          config.maxSqlRetries,
          clock,
          signal,
        );
        if (rows === 0) {
          logger.warn('worker.fenced', { executionId: claimed.id, phase: 'finish_ok' });
          return 'fenced';
        }
        logger.info('worker.execution_completed', {
          executionId: claimed.id,
          progressPercent: 100,
          processedProducts: claimed.totalProducts,
        });
        return 'completed';
      } catch {
        logger.error('worker.sql_finish_error', { executionId: claimed.id });
        return 'sql_error';
      }
    }

    try {
      const rows = await withBoundedRetry(
        () =>
          repo.updateProgress({
            id: claimed.id,
            workerToken: claimed.workerToken,
            progressPercent,
            processedProducts,
            message: `Procesando precios (${processedProducts}/${claimed.totalProducts} productos).`,
          }),
        config.maxSqlRetries,
        clock,
        signal,
      );

      if (rows === 0) {
        logger.warn('worker.fenced', { executionId: claimed.id, phase: 'progress', tick });
        return 'fenced';
      }
    } catch {
      logger.error('worker.sql_progress_error', { executionId: claimed.id, tick });
      return 'sql_error';
    }
  }

  return 'completed';
}

export async function runWorkerSingleCycle(
  repo: RecalculationWorkerRepository,
  config: WorkerConfig,
  workerToken: string,
  clock: Clock,
  random: RandomSource,
  logger: WorkerLogger,
  signal?: AbortSignal,
): Promise<WorkerCycleResult> {
  const recoveredOrphans = await repo.recoverOrphans(config.heartbeatTimeoutSeconds);
  if (recoveredOrphans > 0) {
    logger.warn('worker.orphans_recovered', { recoveredOrphans });
  }

  const failurePlan = createFailurePlan(config, random);
  const claimed = await repo.claimNext({
    workerToken,
    simulatedFailure: failurePlan.simulatedFailure,
    failureTickTarget: failurePlan.failureTickTarget,
  });

  if (!claimed) {
    return {
      recoveredOrphans,
      claimedId: null,
      outcome: 'idle',
    };
  }

  logger.info('worker.execution_claimed', {
    executionId: claimed.id,
    totalProducts: claimed.totalProducts,
    simulatedFailure: claimed.simulatedFailure,
    failureTickTarget: claimed.failureTickTarget,
  });

  const outcome = await processClaimedExecution(repo, claimed, config, clock, logger, signal);

  return {
    recoveredOrphans,
    claimedId: claimed.id,
    outcome,
  };
}
