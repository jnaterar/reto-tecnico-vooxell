import { NextResponse } from 'next/server';
import {
  createPromotionSchema,
  listPromotionsQuerySchema,
} from '@promotion-console/core/contracts';
import { createPromotion, listPromotions } from '@promotion-console/core/server';
import {
  assertSameOrigin,
  getPromotionRepository,
  getWebRuntimeConfig,
  readBoundedJsonBody,
  toApiErrorResponse,
} from '../../../server/promotions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const query = listPromotionsQuerySchema.parse({
      category: searchParams.get('category') ?? undefined,
      type: searchParams.get('type') ?? undefined,
      status: searchParams.get('status') ?? undefined,
      validity: searchParams.get('validity') ?? undefined,
      q: searchParams.get('q') ?? undefined,
      sortBy: searchParams.get('sortBy') ?? undefined,
      sortDir: searchParams.get('sortDir') ?? undefined,
      page: searchParams.get('page') ?? undefined,
      pageSize: searchParams.get('pageSize') ?? undefined,
    });

    const result = await listPromotions(getPromotionRepository(), query);
    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const body = await readBoundedJsonBody(request);
    const input = createPromotionSchema.parse(body);
    const { auditActor } = getWebRuntimeConfig();

    const created = await createPromotion(getPromotionRepository(), input, auditActor);
    return NextResponse.json(created, {
      status: 201,
      headers: { Location: `/api/promotions/${created.id}` },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
