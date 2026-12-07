import { loadRuntimeConfig, type RuntimeConfig } from '../config/index.js';
import type { HealthSnapshot } from '../contracts/index.js';

export function buildHealthSnapshot(config: RuntimeConfig = loadRuntimeConfig()): HealthSnapshot {
  return {
    status: 'ok',
    appEnv: config.appEnv,
    timestamp: new Date().toISOString(),
  };
}

export {
  createPromotion,
  getPromotionById,
  getTodayInLima,
  listCatalogProducts,
  listPromotionHistory,
  listPromotions,
  updatePromotion,
} from '../promotions/application/use-cases.js';
export type { PromotionRepository } from '../promotions/application/ports.js';
export {
  DEFAULT_RECALCULATION_TOTAL_PRODUCTS,
  getActiveRecalculation,
  getRecalculationById,
  listRecalculations,
  startRecalculation,
} from '../recalculations/application/use-cases.js';
export type {
  ClaimRecalculationInput,
  ClaimedRecalculation,
  Clock,
  FinishRecalculationInput,
  RandomSource,
  RecalculationRepository,
  RecalculationWorkerRepository,
  UpdateRecalculationProgressInput,
} from '../recalculations/application/ports.js';
export {
  createFailurePlan,
  processClaimedExecution,
  runWorkerSingleCycle,
  type WorkerCycleResult,
  type WorkerLogger,
} from '../recalculations/application/worker-runner.js';
export { closeSqlPool, createSqlPool, getSqlPool } from '../infrastructure/sql-server/pool.js';
export { createSqlPromotionRepository } from '../infrastructure/sql-server/promotion-repository.js';
export {
  createSqlRecalculationRepository,
  createSqlRecalculationWorkerRepository,
} from '../infrastructure/sql-server/recalculation-repository.js';
