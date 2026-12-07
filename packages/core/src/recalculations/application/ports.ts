import type { PaginatedResult } from '../../contracts/promotions.js';
import type { RecalculationDto, RecalculationStatus } from '../../contracts/recalculations.js';
import type { ListRecalculationsQuery } from '../../promotions/domain/schemas.js';

export interface ClaimedRecalculation {
  readonly id: number;
  readonly status: RecalculationStatus;
  readonly progressPercent: number;
  readonly initiatedBy: string;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly processedProducts: number;
  readonly totalProducts: number;
  readonly workerToken: string;
  readonly heartbeatAt: string | null;
  readonly simulatedFailure: boolean;
  readonly failureTickTarget: number | null;
}

export interface ClaimRecalculationInput {
  readonly workerToken: string;
  readonly simulatedFailure: boolean;
  readonly failureTickTarget: number | null;
}

export interface UpdateRecalculationProgressInput {
  readonly id: number;
  readonly workerToken: string;
  readonly progressPercent: number;
  readonly processedProducts: number;
  readonly message: string;
}

export interface FinishRecalculationInput {
  readonly id: number;
  readonly workerToken: string;
  readonly status: 'OK' | 'ERROR';
  readonly progressPercent: number;
  readonly processedProducts: number;
  readonly message: string;
}

export interface RecalculationRepository {
  start(initiatedBy: string, totalProducts: number): Promise<RecalculationDto>;
  getById(id: number): Promise<RecalculationDto | null>;
  getActive(): Promise<RecalculationDto | null>;
  list(query: ListRecalculationsQuery): Promise<PaginatedResult<RecalculationDto>>;
}

export interface RecalculationWorkerRepository {
  recoverOrphans(timeoutSeconds: number): Promise<number>;
  claimNext(input: ClaimRecalculationInput): Promise<ClaimedRecalculation | null>;
  updateProgress(input: UpdateRecalculationProgressInput): Promise<number>;
  finish(input: FinishRecalculationInput): Promise<number>;
}

export interface Clock {
  now(): Date;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export interface RandomSource {
  next(): number;
}
