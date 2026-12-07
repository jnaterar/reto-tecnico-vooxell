export const CONSOLE_TITLE = 'Consola de Promociones';

export const APP_ENV_VALUES = ['local', 'qa', 'production'] as const;
export type AppEnv = (typeof APP_ENV_VALUES)[number];

export interface HealthSnapshot {
  readonly status: 'ok';
  readonly appEnv: AppEnv;
  readonly timestamp: string;
}

export {
  API_ERROR_CODES,
  DomainError,
  DuplicatePromotionCodeError,
  PromotionNotFoundError,
  RecalculationConflictError,
  RecalculationNotFoundError,
  ValidationError,
  VersionConflictError,
  type ApiErrorCode,
  type ApiErrorPayload,
} from '../promotions/domain/errors.js';

export {
  PROMOTION_CATEGORIES,
  PROMOTION_HISTORY_SORT_FIELDS,
  PROMOTION_OPERATIONS,
  PROMOTION_SORT_FIELDS,
  PROMOTION_TYPES,
  PROMOTION_VALIDITY_STATUSES,
  RECALCULATION_SORT_FIELDS,
  SORT_DIRECTIONS,
  businessDateSchema,
  canonicalDecimalSchema,
  compareCanonicalDecimals,
  createPromotionSchema,
  fixedAmountParametersSchema,
  hexVersionSchema,
  listPromotionHistoryQuerySchema,
  listPromotionsQuerySchema,
  listRecalculationsQuerySchema,
  paginationQuerySchema,
  percentageDecimalSchema,
  percentageParametersSchema,
  positiveDecimalSchema,
  specialPriceParametersSchema,
  twoForOneParametersSchema,
  updatePromotionSchema,
  type CreatePromotionInput,
  type ListPromotionHistoryQuery,
  type ListPromotionsQuery,
  type ListRecalculationsQuery,
  type PaginationQuery,
  type PromotionCategory,
  type PromotionHistorySortField,
  type PromotionOperation,
  type PromotionSortField,
  type PromotionType,
  type PromotionValidityStatus,
  type RecalculationSortField,
  type SortDirection,
  type UpdatePromotionInput,
} from '../promotions/domain/schemas.js';

export type {
  CatalogProductDto,
  PaginatedResult,
  PromotionDto,
  PromotionHistoryEntryDto,
  PromotionParameters,
} from './promotions.js';

export {
  RECALCULATION_STATUSES,
  type ActiveRecalculationResponse,
  type RecalculationDto,
  type RecalculationStatus,
  type StartRecalculationAcceptedResponse,
} from './recalculations.js';

export { startRecalculationBodySchema } from '../recalculations/domain/schemas.js';
