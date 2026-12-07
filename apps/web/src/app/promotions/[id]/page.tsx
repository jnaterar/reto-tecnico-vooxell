import { notFound } from 'next/navigation';
import { PromotionNotFoundError } from '@promotion-console/core/contracts';
import {
  getPromotionById,
  listCatalogProducts,
  listPromotionHistory,
} from '@promotion-console/core/server';
import { PromotionDetailView } from '../../../features/promotions/PromotionDetailView';
import { getPromotionRepository, parsePositiveIntId } from '../../../server/promotions';

export const dynamic = 'force-dynamic';

export default async function PromotionDetailPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id: rawId } = await params;
  const resolvedSearch = await searchParams;
  const wasJustCreated = resolvedSearch.created === '1';

  let id: number;
  try {
    id = parsePositiveIntId(rawId);
  } catch {
    notFound();
  }

  const repo = getPromotionRepository();

  let promotion;
  try {
    promotion = await getPromotionById(repo, id);
  } catch (error: unknown) {
    if (error instanceof PromotionNotFoundError) {
      notFound();
    }
    throw error;
  }

  const [catalogProducts, initialHistoryResult] = await Promise.all([
    listCatalogProducts(repo).catch(() => []),
    listPromotionHistory(repo, id, { page: 1, pageSize: 10 })
      .then((data) => ({ data, error: null as string | null }))
      .catch(() => ({
        data: null,
        error: 'No se pudo cargar el historial inicial de la promoción.',
      })),
  ]);

  return (
    <PromotionDetailView
      promotion={promotion}
      catalogProducts={catalogProducts}
      initialHistory={initialHistoryResult.data}
      historyError={initialHistoryResult.error}
      wasJustCreated={wasJustCreated}
    />
  );
}
