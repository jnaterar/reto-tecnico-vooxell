import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { NextResponse } from 'next/server';
import { isApiDocsEnabled } from '../../../../../server/api-docs-config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_ASSETS: Record<string, string> = {
  'swagger-ui.css': 'text/css; charset=utf-8',
  'swagger-ui-bundle.js': 'application/javascript; charset=utf-8',
};

function resolveSwaggerAssetPath(asset: string): string | null {
  const candidates = [
    resolve(process.cwd(), 'node_modules/swagger-ui-dist', asset),
    resolve(process.cwd(), 'apps/web/.next/standalone/node_modules/swagger-ui-dist', asset),
    resolve(process.cwd(), '../../node_modules/swagger-ui-dist', asset),
    resolve(process.cwd(), 'apps/web/node_modules/swagger-ui-dist', asset),
  ];

  for (const candidate of candidates) {
    if (existsSync(/* turbopackIgnore: true */ candidate)) {
      return candidate;
    }
  }

  return null;
}

interface RouteContext {
  params: Promise<{ asset: string }>;
}

export async function GET(_request: Request, context: RouteContext): Promise<NextResponse> {
  if (!isApiDocsEnabled()) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const { asset } = await context.params;
  const contentType = Object.hasOwn(ALLOWED_ASSETS, asset) ? ALLOWED_ASSETS[asset] : undefined;
  if (!contentType) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const filePath = resolveSwaggerAssetPath(asset);
  if (!filePath) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const content = await readFile(/* turbopackIgnore: true */ filePath);

  return new NextResponse(content, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
