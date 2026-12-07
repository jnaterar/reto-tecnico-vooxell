import type { PaginatedResult } from '../../contracts/promotions.js';
import type {
  ActiveRecalculationResponse,
  RecalculationDto,
} from '../../contracts/recalculations.js';
import { RecalculationNotFoundError } from '../../promotions/domain/errors.js';
import type { ListRecalculationsQuery } from '../../promotions/domain/schemas.js';
import type { RecalculationRepository } from './ports.js';

export const DEFAULT_RECALCULATION_TOTAL_PRODUCTS = 120;

export async function startRecalculation(
  repository: RecalculationRepository,
  initiatedBy: string,
  totalProducts: number = DEFAULT_RECALCULATION_TOTAL_PRODUCTS,
): Promise<RecalculationDto> {
  return repository.start(initiatedBy, totalProducts);
}

export async function getRecalculationById(
  repository: RecalculationRepository,
  id: number,
): Promise<RecalculationDto> {
  const found = await repository.getById(id);
  if (!found) {
    throw new RecalculationNotFoundError();
  }
  return found;
}

export async function getActiveRecalculation(
  repository: RecalculationRepository,
): Promise<ActiveRecalculationResponse> {
  const active = await repository.getActive();
  return {
    active: active !== null,
    execution: active,
  };
}

export async function listRecalculations(
  repository: RecalculationRepository,
  query: ListRecalculationsQuery,
): Promise<PaginatedResult<RecalculationDto>> {
  return repository.list(query);
}
