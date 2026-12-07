import { NextResponse } from 'next/server';
import {
  listRecalculationsQuerySchema,
  startRecalculationBodySchema,
  type StartRecalculationAcceptedResponse,
} from '@promotion-console/core/contracts';
import { listRecalculations, startRecalculation } from '@promotion-console/core/server';
import {
  assertSameOrigin,
  getConfiguredRecalculationTotalProducts,
  getRecalculationRepository,
  getWebRuntimeConfig,
  readOptionalBoundedJsonBody,
  toApiErrorResponse,
} from '../../../server/promotions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const query = listRecalculationsQuerySchema.parse({
      q: searchParams.get('q') ?? undefined,
      sortBy: searchParams.get('sortBy') ?? undefined,
      sortDir: searchParams.get('sortDir') ?? undefined,
      page: searchParams.get('page') ?? undefined,
      pageSize: searchParams.get('pageSize') ?? undefined,
    });

    const result = await listRecalculations(getRecalculationRepository(), query);
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    assertSameOrigin(request);
    const body = await readOptionalBoundedJsonBody(request);
    startRecalculationBodySchema.parse(body);

    const { auditActor } = getWebRuntimeConfig();
    const totalProducts = getConfiguredRecalculationTotalProducts();

    const created = await startRecalculation(
      getRecalculationRepository(),
      auditActor,
      totalProducts,
    );

    const location = `/api/recalculations/${created.id}`;
    const payload: StartRecalculationAcceptedResponse = {
      id: created.id,
      status: created.status,
      location,
      execution: created,
    };

    return NextResponse.json(payload, {
      status: 202,
      headers: {
        Location: location,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
