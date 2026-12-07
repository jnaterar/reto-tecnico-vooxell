import { NextResponse } from 'next/server';
import { updatePromotionSchema } from '@promotion-console/core/contracts';
import { getPromotionById, updatePromotion } from '@promotion-console/core/server';
import {
  assertSameOrigin,
  getPromotionRepository,
  getWebRuntimeConfig,
  parsePositiveIntId,
  readBoundedJsonBody,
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
    const promotion = await getPromotionById(getPromotionRepository(), id);
    return NextResponse.json(promotion, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function PUT(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const { id: rawId } = await context.params;
    const id = parsePositiveIntId(rawId);
    const body = await readBoundedJsonBody(request);
    const input = updatePromotionSchema.parse(body);
    const { auditActor } = getWebRuntimeConfig();

    const updated = await updatePromotion(getPromotionRepository(), id, input, auditActor);
    return NextResponse.json(updated, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
