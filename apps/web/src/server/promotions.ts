import 'server-only';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import {
  loadEnvIfPresent,
  loadRuntimeConfig,
  loadSqlConfig,
  loadWorkerConfig,
  type RuntimeConfig,
} from '@promotion-console/core/config';
import {
  DomainError,
  ValidationError,
  type ApiErrorCode,
  type ApiErrorPayload,
} from '@promotion-console/core/contracts';
import {
  createSqlPromotionRepository,
  createSqlRecalculationRepository,
  getSqlPool,
  type PromotionRepository,
  type RecalculationRepository,
} from '@promotion-console/core/server';

import { assertSameOriginWithConfig } from './origin-guard';

const MAX_MUTATION_BODY_BYTES = 32 * 1024;

let envLoaded = false;
let cachedRepo: PromotionRepository | null = null;
let cachedRecalcRepo: RecalculationRepository | null = null;

function ensureEnvLoaded(): void {
  if (!envLoaded) {
    loadEnvIfPresent();
    envLoaded = true;
  }
}

export function getWebRuntimeConfig(): RuntimeConfig {
  ensureEnvLoaded();
  return loadRuntimeConfig();
}

export function getPromotionRepository(): PromotionRepository {
  ensureEnvLoaded();
  if (!cachedRepo) {
    cachedRepo = createSqlPromotionRepository(() => getSqlPool(loadSqlConfig()));
  }
  return cachedRepo;
}

export function getRecalculationRepository(): RecalculationRepository {
  ensureEnvLoaded();
  if (!cachedRecalcRepo) {
    cachedRecalcRepo = createSqlRecalculationRepository(() => getSqlPool(loadSqlConfig()));
  }
  return cachedRecalcRepo;
}

export function getConfiguredRecalculationTotalProducts(): number {
  ensureEnvLoaded();
  return loadWorkerConfig().totalProducts;
}

export function parsePositiveIntId(rawId: string): number {
  if (!/^[1-9]\d{0,9}$/.test(rawId)) {
    throw new ValidationError('El identificador debe ser un entero positivo válido.');
  }
  const parsed = Number(rawId);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new ValidationError('El identificador está fuera de rango.');
  }
  return parsed;
}

export function assertSameOrigin(request: Request): void {
  const config = getWebRuntimeConfig();
  assertSameOriginWithConfig(request, config.allowedOrigins);
}

export async function readBoundedJsonBody(
  request: Request,
  maxBytes: number = MAX_MUTATION_BODY_BYTES,
): Promise<unknown> {
  const contentType = request.headers.get('content-type') ?? '';
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mediaType !== 'application/json') {
    throw new DomainError(
      'UNSUPPORTED_MEDIA_TYPE',
      415,
      'El encabezado Content-Type debe ser application/json.',
    );
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new DomainError(
        'PAYLOAD_TOO_LARGE',
        413,
        'El cuerpo de la solicitud excede el tamaño máximo permitido.',
      );
    }
  }

  // Leer el stream por fragmentos para hacer cumplir el límite real incluso sin Content-Length.
  let rawText: string;
  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new DomainError(
            'PAYLOAD_TOO_LARGE',
            413,
            'El cuerpo de la solicitud excede el tamaño máximo permitido.',
          );
        }
        chunks.push(value);
      }
    }

    rawText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  } else {
    rawText = await request.text();
    if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
      throw new DomainError(
        'PAYLOAD_TOO_LARGE',
        413,
        'El cuerpo de la solicitud excede el tamaño máximo permitido.',
      );
    }
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw new DomainError('INVALID_JSON', 400, 'El cuerpo JSON está malformado.');
  }
}

export async function readOptionalBoundedJsonBody(
  request: Request,
  maxBytes: number = MAX_MUTATION_BODY_BYTES,
): Promise<unknown> {
  const contentType = request.headers.get('content-type');
  if (!contentType) {
    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > 0) {
      throw new DomainError(
        'UNSUPPORTED_MEDIA_TYPE',
        415,
        'El encabezado Content-Type debe ser application/json.',
      );
    }
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, 'utf8') === 0) {
      return {};
    }
    throw new DomainError(
      'UNSUPPORTED_MEDIA_TYPE',
      415,
      'El encabezado Content-Type debe ser application/json.',
    );
  }
  return readBoundedJsonBody(request, maxBytes);
}

export function toApiErrorResponse(error: unknown): NextResponse<ApiErrorPayload> {
  if (error instanceof DomainError) {
    return NextResponse.json(
      {
        code: error.code,
        message: error.message,
        ...(error.activeExecutionId !== undefined
          ? { activeExecutionId: error.activeExecutionId }
          : {}),
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.statusCode, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({
      field: issue.path.join('.') || 'body',
      message: issue.message,
    }));
    const payload: ApiErrorPayload = {
      code: 'VALIDATION_ERROR',
      message: details[0]?.message ?? 'Los datos enviados no son válidos.',
      details,
    };
    return NextResponse.json(payload, { status: 400 });
  }

  const fallbackCode: ApiErrorCode = 'INTERNAL_ERROR';
  return NextResponse.json(
    {
      code: fallbackCode,
      message: 'Ocurrió un error interno inesperado.',
    },
    { status: 500 },
  );
}
