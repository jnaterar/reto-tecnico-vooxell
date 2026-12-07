import {
  listPromotionsQuerySchema,
  type ListPromotionsQuery,
  type PaginatedResult,
  type PromotionDto,
} from '@promotion-console/core/contracts';
import { listPromotions } from '@promotion-console/core/server';
import { PromotionsListView } from '../../features/promotions/PromotionsListView';
import { getPromotionRepository } from '../../server/promotions';

export const dynamic = 'force-dynamic';

type SearchParamsInput = Promise<Record<string, string | string[] | undefined>>;

function pickFirst(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function PromotionsPage({
  searchParams,
}: {
  readonly searchParams: SearchParamsInput;
}) {
  const raw = await searchParams;
  const parsed = listPromotionsQuerySchema.safeParse({
    category: pickFirst(raw.category),
    type: pickFirst(raw.type),
    status: pickFirst(raw.status),
    validity: pickFirst(raw.validity),
    q: pickFirst(raw.q),
    sortBy: pickFirst(raw.sortBy),
    sortDir: pickFirst(raw.sortDir),
    page: pickFirst(raw.page),
    pageSize: pickFirst(raw.pageSize),
  });

  const query: ListPromotionsQuery = parsed.success
    ? parsed.data
    : {
        page: 1,
        pageSize: 20,
      };

  let result: PaginatedResult<PromotionDto> | null = null;
  let errorMessage: string | null = null;

  try {
    result = await listPromotions(getPromotionRepository(), query);
  } catch {
    errorMessage =
      'Ocurrió un error al consultar las promociones en SQL Server. Intenta nuevamente.';
  }

  return <PromotionsListView query={query} result={result} errorMessage={errorMessage} />;
}
