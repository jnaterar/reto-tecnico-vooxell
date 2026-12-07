import type {
  CatalogProductDto,
  PaginatedResult,
  PromotionDto,
  PromotionHistoryEntryDto,
} from '../../contracts/promotions.js';
import type {
  CreatePromotionInput,
  ListPromotionHistoryQuery,
  ListPromotionsQuery,
  UpdatePromotionInput,
} from '../domain/schemas.js';

export interface PromotionRepository {
  list(filters: ListPromotionsQuery, todayLima: string): Promise<PaginatedResult<PromotionDto>>;
  getById(id: number, todayLima: string): Promise<PromotionDto | null>;
  create(input: CreatePromotionInput, actor: string, todayLima: string): Promise<PromotionDto>;
  update(
    id: number,
    input: UpdatePromotionInput,
    actor: string,
    todayLima: string,
  ): Promise<PromotionDto>;
  listHistory(
    promotionId: number,
    query: ListPromotionHistoryQuery,
  ): Promise<PaginatedResult<PromotionHistoryEntryDto>>;
  listCatalogProducts(): Promise<readonly CatalogProductDto[]>;
}
