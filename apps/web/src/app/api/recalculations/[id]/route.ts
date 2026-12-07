import { NextResponse } from 'next/server';
import { getRecalculationById } from '@promotion-console/core/server';
import {
  getRecalculationRepository,
  parsePositiveIntId,
  toApiErrorResponse,
} from '../../../../server/promotions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    const execution = await getRecalculationById(getRecalculationRepository(), id);
    return NextResponse.json(execution, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
