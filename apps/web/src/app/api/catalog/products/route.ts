import { NextResponse } from 'next/server';
import { listCatalogProducts } from '@promotion-console/core/server';
import { getPromotionRepository, toApiErrorResponse } from '../../../../server/promotions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  try {
    const items = await listCatalogProducts(getPromotionRepository());
    return NextResponse.json({ items }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
