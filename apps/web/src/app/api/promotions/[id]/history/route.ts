import { NextResponse } from 'next/server';
import { listPromotionHistoryQuerySchema } from '@promotion-console/core/contracts';
import { listPromotionHistory } from '@promotion-console/core/server';
import {
  getPromotionRepository,
  parsePositiveIntId,
  toApiErrorResponse,
} from '../../../../../server/promotions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    const { searchParams } = new URL(request.url);
    const query = listPromotionHistoryQuerySchema.parse({
      q: searchParams.get('q') ?? undefined,
      sortBy: searchParams.get('sortBy') ?? undefined,
      sortDir: searchParams.get('sortDir') ?? undefined,
      page: searchParams.get('page') ?? undefined,
      pageSize: searchParams.get('pageSize') ?? undefined,
    });

    const history = await listPromotionHistory(getPromotionRepository(), id, query);
    return NextResponse.json(history, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
