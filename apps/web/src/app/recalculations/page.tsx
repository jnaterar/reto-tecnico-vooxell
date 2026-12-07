import type { PaginatedResult, RecalculationDto } from '@promotion-console/core/contracts';
import { getActiveRecalculation, listRecalculations } from '@promotion-console/core/server';
import { RecalculationsView } from '../../features/recalculations/RecalculationsView';
import { getRecalculationRepository } from '../../server/promotions';

export const dynamic = 'force-dynamic';

export default async function RecalculationsPage() {
  const repo = getRecalculationRepository();

  let initialActiveExecution: RecalculationDto | null = null;
  let initialHistory: PaginatedResult<RecalculationDto> | null = null;
  let initialError: string | null = null;

  try {
    const [activeRes, history] = await Promise.all([
      getActiveRecalculation(repo),
      listRecalculations(repo, { page: 1, pageSize: 10 }),
    ]);
    initialActiveExecution = activeRes.execution;
    initialHistory = history;
  } catch {
    initialError = 'No se pudo consultar el estado de recálculo en SQL Server.';
  }

  return (
    <RecalculationsView
      initialActiveExecution={initialActiveExecution}
      initialHistory={initialHistory}
      initialError={initialError}
    />
  );
}
