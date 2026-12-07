import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createPromotionSchema,
  updatePromotionSchema,
  type ActiveRecalculationResponse,
  type ApiErrorPayload,
  type CatalogProductDto,
  type HealthSnapshot,
  type PaginatedResult,
  type PromotionDto,
  type PromotionHistoryEntryDto,
  type RecalculationDto,
  type StartRecalculationAcceptedResponse,
} from '@promotion-console/core/contracts';
import { GET as getAsset } from '../app/api/docs/assets/[asset]/route';
import { GET as getOpenApiJson } from '../app/api/docs/openapi.json/route';
import { buildOpenApiDocument } from './openapi-spec';

const API_ROOT = resolve(import.meta.dirname, '../app/api');

function collectRouteFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectRouteFiles(fullPath));
    } else if (entry.isFile() && entry.name === 'route.ts') {
      files.push(fullPath);
    }
  }
  return files;
}

function toOpenApiPath(routeFile: string): string {
  const rel = relative(API_ROOT, routeFile).replaceAll('\\', '/');
  const dirPart = rel.replace(/\/route\.ts$/, '');
  const normalized = dirPart.replace(/\[([^\]]+)\]/g, '{$1}');
  return `/api/${normalized}`;
}

function extractHttpMethods(source: string): string[] {
  const matches = source.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g);
  return Array.from(matches, (m) => (m[1] ?? '').toLowerCase())
    .filter((method) => method.length > 0)
    .sort();
}

function createSchemaValidator() {
  const doc = buildOpenApiDocument();
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);

  for (const [name, schema] of Object.entries(doc.components.schemas)) {
    ajv.addSchema(
      {
        $id: `#/components/schemas/${name}`,
        ...(schema as Record<string, unknown>),
      },
      `#/components/schemas/${name}`,
    );
  }

  return { doc, ajv };
}

describe('OpenAPI specification & route parity', () => {
  const originalAppEnv = process.env.APP_ENV;
  const originalEnableApiDocs = process.env.ENABLE_API_DOCS;

  afterEach(() => {
    if (originalAppEnv === undefined) {
      delete process.env.APP_ENV;
    } else {
      process.env.APP_ENV = originalAppEnv;
    }

    if (originalEnableApiDocs === undefined) {
      delete process.env.ENABLE_API_DOCS;
    } else {
      process.env.ENABLE_API_DOCS = originalEnableApiDocs;
    }
  });

  it('valida sintaxis y referencias $ref de OpenAPI 3.0.3', async () => {
    const doc = buildOpenApiDocument();
    const cloned = JSON.parse(JSON.stringify(doc)) as Parameters<typeof SwaggerParser.validate>[0];
    const validated = await SwaggerParser.validate(cloned);

    expect(validated.info.title).toContain('Consola de Promociones');
    expect(doc.servers).toEqual([
      {
        url: '/',
        description: 'Mismo origen del entorno actual (sin puertos ni hosts fijos)',
      },
    ]);
  });

  it('corresponde 1:1 con los route handlers reales de /api (excluyendo /api/docs/*)', () => {
    const doc = buildOpenApiDocument();
    const routeFiles = collectRouteFiles(API_ROOT).filter(
      (file) => !relative(API_ROOT, file).replaceAll('\\', '/').startsWith('docs/'),
    );

    const handlerOperations = new Map<string, string[]>();
    for (const file of routeFiles) {
      const openApiPath = toOpenApiPath(file);
      const methods = extractHttpMethods(readFileSync(file, 'utf8'));
      handlerOperations.set(openApiPath, methods);
    }

    const documentedPaths = Object.keys(doc.paths).sort();
    expect(documentedPaths).toEqual(Array.from(handlerOperations.keys()).sort());

    for (const [pathKey, expectedMethods] of handlerOperations.entries()) {
      const pathItem = doc.paths[pathKey] ?? {};
      const documentedMethods = Object.keys(pathItem)
        .filter((key) => ['get', 'post', 'put', 'patch', 'delete'].includes(key))
        .sort();
      expect(documentedMethods).toEqual(expectedMethods);
    }
  });

  it('no expone campos internos ni secretos en la especificación', () => {
    const serialized = JSON.stringify(buildOpenApiDocument());
    expect(serialized).not.toContain('worker_token');
    expect(serialized).not.toContain('workerToken');
    expect(serialized).not.toContain('decision_fallo');
    expect(serialized).not.toContain('tick_fallo');
    expect(serialized).not.toContain('MSSQL_SA_PASSWORD');
    expect(serialized).not.toContain('MSSQL_RUNTIME_PASSWORD');
  });

  it('valida ejemplos de entrada contra Zod y contra los esquemas OpenAPI', () => {
    const { ajv } = createSchemaValidator();
    const validateCreate = ajv.getSchema('#/components/schemas/CreatePromotionRequest');
    const validateUpdate = ajv.getSchema('#/components/schemas/UpdatePromotionRequest');
    expect(validateCreate).toBeDefined();
    expect(validateUpdate).toBeDefined();

    const createSamples = [
      {
        code: 'PROMO-GRANDE-2026',
        name: 'Campaña importe alto exacto',
        category: 'ABARROTES',
        productCode: null,
        type: 'MONTO_FIJO',
        parameters: { amount: '123456789012.34', minimumPurchase: '500.00' },
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        isActive: true,
      },
      {
        code: 'PROMO-DTO-15',
        name: '15% en bebidas',
        category: 'BEBIDAS',
        productCode: null,
        type: 'PORCENTAJE',
        parameters: { percentage: '15.50', capAmount: '80.00' },
        validFrom: '2026-03-01',
        validTo: '2026-03-31',
        isActive: true,
      },
      {
        code: 'PROMO-2X1-CAFE',
        name: '2x1 café',
        category: 'ABARROTES',
        productCode: 'PROD-001',
        type: 'DOS_POR_UNO',
        parameters: { productCode: 'PROD-001' },
        validFrom: '2026-04-01',
        validTo: '2026-04-30',
        isActive: true,
      },
      {
        code: 'PROMO-ESP-1990',
        name: 'Precio especial',
        category: 'LACTEOS',
        productCode: 'PROD-002',
        type: 'PRECIO_ESPECIAL',
        parameters: { price: '19.90' },
        validFrom: '2026-05-01',
        validTo: '2026-05-15',
        isActive: true,
      },
    ];

    for (const sample of createSamples) {
      expect(createPromotionSchema.safeParse(sample).success).toBe(true);
      expect(validateCreate?.(sample)).toBe(true);
    }

    const updateSample = {
      expectedVersion: '0x00000000000007D1',
      ...createSamples[0],
      isActive: false,
    };
    expect(updatePromotionSchema.safeParse(updateSample).success).toBe(true);
    expect(validateUpdate?.(updateSample)).toBe(true);
  });

  it('valida respuestas representativas y errores (400/404/409) contra los esquemas OpenAPI', () => {
    const { ajv } = createSchemaValidator();

    const promoSample: PromotionDto = {
      id: 101,
      code: 'PROMO-GRANDE-2026',
      name: 'Campaña importe alto exacto',
      category: 'ABARROTES',
      productCode: null,
      type: 'MONTO_FIJO',
      parameters: {
        type: 'MONTO_FIJO',
        amount: '123456789012.34',
        minimumPurchase: '500.00',
      },
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      isActive: true,
      version: '0x00000000000007D1',
      updatedBy: 'consola-operador',
      updatedAt: '2026-12-06T20:00:00.000Z',
      validityStatus: 'VIGENTE',
    };

    const paginatedPromos: PaginatedResult<PromotionDto> = {
      items: [promoSample],
      page: 1,
      pageSize: 20,
      total: 1,
      totalPages: 1,
    };

    const historySample: PaginatedResult<PromotionHistoryEntryDto> = {
      items: [
        {
          id: 1,
          promotionId: 101,
          operation: 'CREAR',
          previousValues: null,
          newValues: { codigo: 'PROMO-GRANDE-2026' },
          user: 'consola-operador',
          occurredAt: '2026-12-06T20:00:00.000Z',
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
      totalPages: 1,
    };

    const catalogSample: { items: CatalogProductDto[] } = {
      items: [
        {
          code: 'PROD-001',
          name: 'Café molido clásico 250g',
          category: 'ABARROTES',
          referencePrice: '24.90',
          isActive: true,
        },
      ],
    };

    const recalcSample: RecalculationDto = {
      id: 42,
      status: 'PENDIENTE',
      progressPercent: 0,
      initiatedBy: 'consola-operador',
      createdAt: '2026-12-06T20:00:00.000Z',
      startedAt: null,
      finishedAt: null,
      processedProducts: 0,
      totalProducts: 120,
      message: 'Recálculo en cola.',
      heartbeatAt: null,
    };

    const acceptedSample: StartRecalculationAcceptedResponse = {
      id: 42,
      status: 'PENDIENTE',
      location: '/api/recalculations/42',
      execution: recalcSample,
    };

    const activeSample: ActiveRecalculationResponse = {
      active: true,
      execution: recalcSample,
    };

    const healthSample: HealthSnapshot = {
      status: 'ok',
      appEnv: 'local',
      timestamp: '2026-12-06T20:00:00.000Z',
    };

    const errorSamples: ApiErrorPayload[] = [
      {
        code: 'VALIDATION_ERROR',
        message: 'Datos inválidos',
        details: [{ field: 'validTo', message: 'Fecha inválida' }],
      },
      { code: 'PROMOTION_NOT_FOUND', message: 'No existe' },
      { code: 'VERSION_CONFLICT', message: 'Conflicto de versión' },
      { code: 'DUPLICATE_CODE', message: 'Código duplicado' },
      { code: 'RECALCULATION_CONFLICT', message: 'Ya activo', activeExecutionId: 42 },
    ];

    expect(ajv.getSchema('#/components/schemas/PromotionDto')?.(promoSample)).toBe(true);
    expect(ajv.getSchema('#/components/schemas/PaginatedPromotionList')?.(paginatedPromos)).toBe(
      true,
    );
    expect(ajv.getSchema('#/components/schemas/PaginatedPromotionHistory')?.(historySample)).toBe(
      true,
    );
    expect(ajv.getSchema('#/components/schemas/CatalogProductListResponse')?.(catalogSample)).toBe(
      true,
    );
    expect(
      ajv.getSchema('#/components/schemas/StartRecalculationAcceptedResponse')?.(acceptedSample),
    ).toBe(true);
    expect(ajv.getSchema('#/components/schemas/ActiveRecalculationResponse')?.(activeSample)).toBe(
      true,
    );
    expect(ajv.getSchema('#/components/schemas/HealthSnapshot')?.(healthSample)).toBe(true);

    const validateError = ajv.getSchema('#/components/schemas/ApiErrorPayload');
    for (const errSample of errorSamples) {
      expect(validateError?.(errSample)).toBe(true);
    }
  });

  it('restringe las rutas /api/docs/* a APP_ENV=local salvo ENABLE_API_DOCS explícito', async () => {
    process.env.APP_ENV = 'qa';
    delete process.env.ENABLE_API_DOCS;

    const qaSpecRes = await getOpenApiJson();
    expect(qaSpecRes.status).toBe(404);

    const qaAssetRes = await getAsset(
      new Request('http://127.0.0.1/api/docs/assets/swagger-ui.css'),
      {
        params: Promise.resolve({ asset: 'swagger-ui.css' }),
      },
    );
    expect(qaAssetRes.status).toBe(404);

    process.env.ENABLE_API_DOCS = 'true';
    const qaEnabledRes = await getOpenApiJson();
    expect(qaEnabledRes.status).toBe(200);

    process.env.APP_ENV = 'local';
    process.env.ENABLE_API_DOCS = 'false';
    const localDisabledRes = await getOpenApiJson();
    expect(localDisabledRes.status).toBe(404);

    delete process.env.ENABLE_API_DOCS;
    const localDefaultRes = await getOpenApiJson();
    expect(localDefaultRes.status).toBe(200);
  });
});
