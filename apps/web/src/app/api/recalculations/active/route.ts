import { NextResponse } from 'next/server';
import { getActiveRecalculation } from '@promotion-console/core/server';
import { getRecalculationRepository, toApiErrorResponse } from '../../../../server/promotions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  try {
    const result = await getActiveRecalculation(getRecalculationRepository());
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
