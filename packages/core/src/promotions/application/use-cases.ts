import type {
  CatalogProductDto,
  PaginatedResult,
  PromotionDto,
  PromotionHistoryEntryDto,
} from '../../contracts/promotions.js';
import { PromotionNotFoundError } from '../domain/errors.js';
import type {
  CreatePromotionInput,
  ListPromotionHistoryQuery,
  ListPromotionsQuery,
  UpdatePromotionInput,
} from '../domain/schemas.js';
import type { PromotionRepository } from './ports.js';

/**
 * Calcula la fecha de negocio actual ("hoy") en zona horaria America/Lima (YYYY-MM-DD).
 */
export function getTodayInLima(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export async function listPromotions(
  repo: PromotionRepository,
  filters: ListPromotionsQuery,
  todayLima: string = getTodayInLima(),
): Promise<PaginatedResult<PromotionDto>> {
  return repo.list(filters, todayLima);
}

export async function getPromotionById(
  repo: PromotionRepository,
  id: number,
  todayLima: string = getTodayInLima(),
): Promise<PromotionDto> {
  const promotion = await repo.getById(id, todayLima);
  if (!promotion) {
    throw new PromotionNotFoundError();
  }
  return promotion;
}

export async function createPromotion(
  repo: PromotionRepository,
  input: CreatePromotionInput,
  actor: string,
  todayLima: string = getTodayInLima(),
): Promise<PromotionDto> {
  return repo.create(input, actor, todayLima);
}

export async function updatePromotion(
  repo: PromotionRepository,
  id: number,
  input: UpdatePromotionInput,
  actor: string,
  todayLima: string = getTodayInLima(),
): Promise<PromotionDto> {
  return repo.update(id, input, actor, todayLima);
}

export async function listPromotionHistory(
  repo: PromotionRepository,
  promotionId: number,
  query: ListPromotionHistoryQuery,
  todayLima: string = getTodayInLima(),
): Promise<PaginatedResult<PromotionHistoryEntryDto>> {
  const existing = await repo.getById(promotionId, todayLima);
  if (!existing) {
    throw new PromotionNotFoundError();
  }
  return repo.listHistory(promotionId, query);
}

export async function listCatalogProducts(
  repo: PromotionRepository,
): Promise<readonly CatalogProductDto[]> {
  return repo.listCatalogProducts();
}
