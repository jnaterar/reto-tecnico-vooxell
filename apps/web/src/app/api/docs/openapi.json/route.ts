import { NextResponse } from 'next/server';
import { buildOpenApiDocument } from '../../../../server/openapi-spec';
import { isApiDocsEnabled } from '../../../../server/api-docs-config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  if (!isApiDocsEnabled()) {
    return NextResponse.json(
      {
        code: 'API_DOCS_DISABLED',
        message: 'La documentación OpenAPI no está habilitada en este ambiente.',
      },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return NextResponse.json(buildOpenApiDocument(), {
    status: 200,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
