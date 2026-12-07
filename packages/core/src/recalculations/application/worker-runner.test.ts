import { describe, expect, it } from 'vitest';
import type { WorkerConfig } from '../../config/index.js';
import type {
  ClaimRecalculationInput,
  ClaimedRecalculation,
  Clock,
  FinishRecalculationInput,
  RandomSource,
  RecalculationWorkerRepository,
  UpdateRecalculationProgressInput,
} from './ports.js';
import { runWorkerSingleCycle, type WorkerLogger } from './worker-runner.js';

function createFakeClock(): Clock {
  let current = 1_700_000_000_000;
  return {
    now: () => new Date(current),
    sleep: async (ms: number, signal?: AbortSignal) => {
      if (signal?.aborted) {
        throw new Error('aborted');
      }
      current += ms;
    },
  };
}

function createSilentLogger(): WorkerLogger {
  return {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
}

function createBaseConfig(overrides: Partial<WorkerConfig> = {}): WorkerConfig {
  return {
    pollIntervalMs: 1000,
    tickIntervalMs: 2000,
    totalTicks: 10,
    totalProducts: 100,
    failureProbability: 0.2,
    failureTickOverride: null,
    heartbeatTimeoutSeconds: 30,
    recoveryIntervalMs: 10_000,
    maxSqlRetries: 2,
    ...overrides,
  };
}

describe('worker-runner determinista', () => {
  it('completa con éxito determinista (100% y productos totales) sin esperar tiempo real', async () => {
    const progressUpdates: UpdateRecalculationProgressInput[] = [];
    const finishes: FinishRecalculationInput[] = [];

    const repo: RecalculationWorkerRepository = {
      recoverOrphans: async () => 0,
      claimNext: async (input: ClaimRecalculationInput): Promise<ClaimedRecalculation> => ({
        id: 1,
        status: 'EN_CURSO',
        progressPercent: 0,
        initiatedBy: 'test-actor',
        createdAt: '2026-01-01T00:00:00.000Z',
        startedAt: '2026-01-01T00:00:00.000Z',
        processedProducts: 0,
        totalProducts: 100,
        workerToken: input.workerToken,
        heartbeatAt: '2026-01-01T00:00:00.000Z',
        simulatedFailure: input.simulatedFailure,
        failureTickTarget: input.failureTickTarget,
      }),
      updateProgress: async (input) => {
        progressUpdates.push(input);
        return 1;
      },
      finish: async (input) => {
        finishes.push(input);
        return 1;
      },
    };

    const random: RandomSource = { next: () => 0.95 }; // > 0.2 => éxito
    const result = await runWorkerSingleCycle(
      repo,
      createBaseConfig(),
      'TOKEN-1',
      createFakeClock(),
      random,
      createSilentLogger(),
    );

    expect(result.outcome).toBe('completed');
    expect(progressUpdates).toHaveLength(9);
    expect(finishes).toHaveLength(1);
    expect(finishes[0]).toMatchObject({
      status: 'OK',
      progressPercent: 100,
      processedProducts: 100,
    });

    // Verificar monotonicidad estricta
    for (let i = 1; i < progressUpdates.length; i += 1) {
      expect(progressUpdates[i].progressPercent).toBeGreaterThanOrEqual(
        progressUpdates[i - 1].progressPercent,
      );
      expect(progressUpdates[i].processedProducts).toBeGreaterThanOrEqual(
        progressUpdates[i - 1].processedProducts,
      );
    }
  });

  it('falla de forma determinista tras avance visible según decisión persistida', async () => {
    const progressUpdates: UpdateRecalculationProgressInput[] = [];
    const finishes: FinishRecalculationInput[] = [];

    const repo: RecalculationWorkerRepository = {
      recoverOrphans: async () => 0,
      claimNext: async (input): Promise<ClaimedRecalculation> => ({
        id: 2,
        status: 'EN_CURSO',
        progressPercent: 0,
        initiatedBy: 'test-actor',
        createdAt: '2026-01-01T00:00:00.000Z',
        startedAt: '2026-01-01T00:00:00.000Z',
        processedProducts: 0,
        totalProducts: 100,
        workerToken: input.workerToken,
        heartbeatAt: '2026-01-01T00:00:00.000Z',
        simulatedFailure: input.simulatedFailure,
        failureTickTarget: input.failureTickTarget,
      }),
      updateProgress: async (input) => {
        progressUpdates.push(input);
        return 1;
      },
      finish: async (input) => {
        finishes.push(input);
        return 1;
      },
    };

    // random.next() = 0.05 (< 0.2 => falla) y segundo llamado = 0.5 para elegir tick
    let calls = 0;
    const random: RandomSource = {
      next: () => {
        calls += 1;
        return calls === 1 ? 0.05 : 0.5;
      },
    };

    const result = await runWorkerSingleCycle(
      repo,
      createBaseConfig(),
      'TOKEN-2',
      createFakeClock(),
      random,
      createSilentLogger(),
    );

    expect(result.outcome).toBe('failed_simulated');
    expect(calls).toBe(2); // No vuelve a sortear en cada tick
    expect(progressUpdates.length).toBeGreaterThanOrEqual(1);
    expect(finishes).toHaveLength(1);
    expect(finishes[0].status).toBe('ERROR');
    expect(finishes[0].progressPercent).toBeGreaterThan(0);
    expect(finishes[0].progressPercent).toBeLessThan(100);
  });

  it('aborta inmediatamente si pierde fencing (0 filas afectadas en updateProgress)', async () => {
    const progressUpdates: UpdateRecalculationProgressInput[] = [];
    const finishes: FinishRecalculationInput[] = [];

    const repo: RecalculationWorkerRepository = {
      recoverOrphans: async () => 0,
      claimNext: async (input): Promise<ClaimedRecalculation> => ({
        id: 3,
        status: 'EN_CURSO',
        progressPercent: 0,
        initiatedBy: 'test-actor',
        createdAt: '2026-01-01T00:00:00.000Z',
        startedAt: '2026-01-01T00:00:00.000Z',
        processedProducts: 0,
        totalProducts: 100,
        workerToken: input.workerToken,
        heartbeatAt: '2026-01-01T00:00:00.000Z',
        simulatedFailure: false,
        failureTickTarget: null,
      }),
      updateProgress: async (input) => {
        progressUpdates.push(input);
        return progressUpdates.length >= 2 ? 0 : 1;
      },
      finish: async (input) => {
        finishes.push(input);
        return 1;
      },
    };

    const result = await runWorkerSingleCycle(
      repo,
      createBaseConfig(),
      'TOKEN-STALE',
      createFakeClock(),
      { next: () => 0.99 },
      createSilentLogger(),
    );

    expect(result.outcome).toBe('fenced');
    expect(progressUpdates).toHaveLength(2);
    expect(finishes).toHaveLength(0);
  });
});
