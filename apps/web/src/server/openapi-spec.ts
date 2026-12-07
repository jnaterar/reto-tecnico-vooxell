import {
  API_ERROR_CODES,
  APP_ENV_VALUES,
  CONSOLE_TITLE,
  PROMOTION_CATEGORIES,
  PROMOTION_HISTORY_SORT_FIELDS,
  PROMOTION_OPERATIONS,
  PROMOTION_SORT_FIELDS,
  PROMOTION_TYPES,
  PROMOTION_VALIDITY_STATUSES,
  RECALCULATION_SORT_FIELDS,
  RECALCULATION_STATUSES,
  SORT_DIRECTIONS,
} from '@promotion-console/core/contracts';

type JsonValue =
  string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export interface OpenApiDocument {
  readonly openapi: '3.0.3';
  readonly info: {
    readonly title: string;
    readonly version: string;
    readonly description: string;
  };
  readonly servers: ReadonlyArray<{
    readonly url: string;
    readonly description: string;
  }>;
  readonly tags: ReadonlyArray<{
    readonly name: string;
    readonly description: string;
  }>;
  readonly paths: Record<string, Record<string, JsonValue>>;
  readonly components: {
    readonly schemas: Record<string, JsonValue>;
    readonly parameters: Record<string, JsonValue>;
    readonly responses: Record<string, JsonValue>;
  };
}

const CANONICAL_DECIMAL_PATTERN = '^(0|[1-9]\\d{0,14})(\\.\\d{1,2})?$';
const DATE_YYYY_MM_DD_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';
const HEX_VERSION_PATTERN = '^0x[0-9a-fA-F]{16}$';

function buildPromotionRequestVariant(
  typeLiteral: (typeof PROMOTION_TYPES)[number],
  parametersRef: string,
  includeExpectedVersion: boolean,
): Record<string, JsonValue> {
  const required = [
    ...(includeExpectedVersion ? ['expectedVersion'] : []),
    'code',
    'name',
    'category',
    'type',
    'parameters',
    'validFrom',
    'validTo',
  ];

  const properties: Record<string, JsonValue> = {
    ...(includeExpectedVersion
      ? {
          expectedVersion: { $ref: '#/components/schemas/HexVersion' },
        }
      : {}),
    code: {
      type: 'string',
      minLength: 1,
      maxLength: 40,
      description:
        'Código único de la promoción. Se recorta y normaliza a mayúsculas en el servidor.',
      example: 'PROMO-VERANO-2026',
    },
    name: {
      type: 'string',
      minLength: 1,
      maxLength: 120,
      description: 'Nombre descriptivo de la promoción.',
      example: 'Campaña monto fijo verano',
    },
    category: {
      type: 'string',
      minLength: 1,
      maxLength: 60,
      description: `Categoría comercial (normalizada a mayúsculas). Valores sugeridos del dominio: ${PROMOTION_CATEGORIES.join(', ')}.`,
      example: 'ABARROTES',
    },
    productCode: {
      type: 'string',
      nullable: true,
      maxLength: 40,
      description:
        'Código de producto objetivo opcional (normalizado a mayúsculas; vacío equivale a null). En DOS_POR_UNO es obligatorio y debe coincidir con parameters.productCode.',
      example: null,
    },
    type: {
      type: 'string',
      enum: [typeLiteral],
      description: `Mecánica de la promoción (${typeLiteral}).`,
    },
    parameters: { $ref: parametersRef },
    validFrom: { $ref: '#/components/schemas/BusinessDate' },
    validTo: { $ref: '#/components/schemas/BusinessDate' },
    isActive: {
      type: 'boolean',
      default: true,
      description: 'Indica si la promoción está activa.',
    },
  };

  return {
    type: 'object',
    additionalProperties: false,
    required,
    properties,
  };
}

function errorResponseRef(
  description: string,
  examples: Record<string, { readonly summary: string; readonly value: Record<string, JsonValue> }>,
): Record<string, JsonValue> {
  return {
    description,
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ApiErrorPayload' },
        examples,
      },
    },
  };
}

/**
 * Construye el documento OpenAPI 3.0.3 reutilizando constantes de dominio de @promotion-console/core/contracts.
 * Las reglas cruzadas de Zod y validaciones en SQL Server se documentan explícitamente porque JSON Schema
 * no expresa aritmética decimal exacta, fechas de calendario ni bloqueos transaccionales.
 */
export function buildOpenApiDocument(): OpenApiDocument {
  return {
    openapi: '3.0.3',
    info: {
      title: `${CONSOLE_TITLE} — API HTTP`,
      version: '1.0.0',
      description: [
        'Documentación OpenAPI de las rutas HTTP realmente implementadas en la consola de promociones y recálculo de precios.',
        '',
        '**Aviso de uso seguro:** Las operaciones de escritura (`POST`, `PUT`) modifican los datos del entorno actual. Utiliza únicamente datos ficticios.',
        '',
        '**Notas clave del contrato:**',
        '- **Importes y porcentajes:** Se envían y devuelven como cadenas decimales canónicas (`string`, hasta 2 decimales) para evitar pérdida de precisión IEEE 754; nunca como `number`.',
        '- **Fechas de negocio:** `validFrom` y `validTo` usan formato `YYYY-MM-DD` (fecha inclusiva evaluada en `America/Lima`).',
        '- **Concurrencia optimista:** Toda edición o cambio de estado (`PUT /api/promotions/{id}`) exige `expectedVersion` (`0x` + 16 dígitos hexadecimales). Consulta primero `GET /api/promotions/{id}` para obtener la versión vigente; si cambió, el servidor responde `409 VERSION_CONFLICT` sin sobrescribir.',
        '- **Recálculo asíncrono:** `POST /api/recalculations` encola la ejecución bajo bloqueo global `sp_getapplock` y responde `202 Accepted` inmediato (`PENDIENTE`), sin esperar la finalización. El `id` devuelto permite consultar el avance en `GET /api/recalculations/{id}` o `GET /api/recalculations/active`.',
        '- **Comportamiento esperado del recálculo:** El worker independiente simula ~60 s en configuración estándar y sortea un fallo simulado con probabilidad normal `0.2` (20%) una sola vez por ejecución; terminar en `ERROR` es un resultado posible y esperado. No existen parámetros públicos para forzar resultado o duración.',
        '- **Reglas fuera de JSON Schema:** Validaciones cruzadas (`validTo >= validFrom`, fechas reales de calendario, `1.00 <= percentage <= 90.00`, `amount > 0`, coincidencia de `productCode` en `DOS_POR_UNO`, unicidad de código, `rowversion` y exclusión global) se validan en Zod y en procedimientos almacenados de SQL Server.',
        '- **Seguridad local:** Las mutaciones exigen mismo origen (`Origin` / `Sec-Fetch-Site`) y `Content-Type: application/json` (máximo 32 KB). Esta documentación local no sustituye autenticación.',
      ].join('\n'),
    },
    servers: [
      {
        url: '/',
        description: 'Mismo origen del entorno actual (sin puertos ni hosts fijos)',
      },
    ],
    tags: [
      {
        name: 'Promociones',
        description:
          'Listado paginado, alta, detalle, edición, cambio de estado e historial de auditoría.',
      },
      {
        name: 'Catálogo',
        description: 'Catálogo ficticio de productos consumido por los formularios.',
      },
      {
        name: 'Recálculos',
        description:
          'Inicio asíncrono con exclusión global, consulta de ejecución activa, detalle e historial.',
      },
      {
        name: 'Salud',
        description: 'Comprobación básica de disponibilidad del proceso web.',
      },
    ],
    paths: {
      '/api/promotions': {
        get: {
          tags: ['Promociones'],
          summary: 'Listar promociones con filtros y paginación en servidor',
          description:
            'Devuelve promociones paginadas ordenadas por `actualizado_en DESC, id DESC`. Todos los parámetros de filtro son opcionales.',
          parameters: [
            {
              name: 'category',
              in: 'query',
              required: false,
              schema: { type: 'string', maxLength: 60 },
              description: `Filtro exacto por categoría (normalizada a mayúsculas). Ejemplos: ${PROMOTION_CATEGORIES.join(', ')}.`,
            },
            {
              name: 'type',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: [...PROMOTION_TYPES] },
              description: 'Filtro por mecánica de promoción.',
            },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['ACTIVA', 'INACTIVA'] },
              description: 'Filtro por estado operativo (`isActive`).',
            },
            {
              name: 'validity',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: [...PROMOTION_VALIDITY_STATUSES] },
              description: 'Filtro por vigencia calculada según fecha actual en `America/Lima`.',
            },
            { $ref: '#/components/parameters/SearchQueryParam' },
            {
              name: 'sortBy',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: [...PROMOTION_SORT_FIELDS] },
              description:
                'Campo opcional para ordenar el listado en servidor. Si se omite, ordena por `actualizado_en DESC, id DESC`.',
            },
            { $ref: '#/components/parameters/SortDirQueryParam' },
            { $ref: '#/components/parameters/PageQueryParam' },
            { $ref: '#/components/parameters/PageSizeQueryParam' },
          ],
          responses: {
            '200': {
              description: 'Listado paginado de promociones.',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/PaginatedPromotionList' },
                },
              },
            },
            '400': errorResponseRef('Parámetros de consulta inválidos.', {
              validationError: {
                summary: 'pageSize fuera de rango',
                value: {
                  code: 'VALIDATION_ERROR',
                  message: 'pageSize no puede exceder 100.',
                  details: [{ field: 'pageSize', message: 'pageSize no puede exceder 100.' }],
                },
              },
            }),
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
        post: {
          tags: ['Promociones'],
          summary: 'Crear una nueva promoción',
          description:
            'Crea una promoción mediante procedimiento almacenado y registra la entrada `CREAR` en `promocion_historial` dentro de la misma transacción. Los ejemplos usan códigos ficticios que pueden requerir ajuste si ya existen en el entorno.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreatePromotionRequest' },
                examples: {
                  montoFijoImporteGrandeExacto: {
                    summary: 'MONTO_FIJO con importe grande exacto (string decimal)',
                    value: {
                      code: 'PROMO-GRANDE-2026',
                      name: 'Campaña importe alto exacto',
                      category: 'ABARROTES',
                      productCode: null,
                      type: 'MONTO_FIJO',
                      parameters: {
                        amount: '123456789012.34',
                        minimumPurchase: '500.00',
                      },
                      validFrom: '2026-01-01',
                      validTo: '2026-12-31',
                      isActive: true,
                    },
                  },
                  porcentajeConTope: {
                    summary: 'PORCENTAJE entre 1 y 90 con tope opcional',
                    value: {
                      code: 'PROMO-DTO-15',
                      name: '15% en bebidas seleccionadas',
                      category: 'BEBIDAS',
                      productCode: null,
                      type: 'PORCENTAJE',
                      parameters: {
                        percentage: '15.50',
                        capAmount: '80.00',
                      },
                      validFrom: '2026-03-01',
                      validTo: '2026-03-31',
                      isActive: true,
                    },
                  },
                  dosPorUno: {
                    summary: 'DOS_POR_UNO (productCode coincide con parameters.productCode)',
                    value: {
                      code: 'PROMO-2X1-CAFE',
                      name: '2x1 en café molido',
                      category: 'ABARROTES',
                      productCode: 'PROD-001',
                      type: 'DOS_POR_UNO',
                      parameters: {
                        productCode: 'PROD-001',
                      },
                      validFrom: '2026-04-01',
                      validTo: '2026-04-30',
                      isActive: true,
                    },
                  },
                  precioEspecial: {
                    summary: 'PRECIO_ESPECIAL con precio positivo',
                    value: {
                      code: 'PROMO-ESP-1990',
                      name: 'Precio especial lácteos',
                      category: 'LACTEOS',
                      productCode: 'PROD-002',
                      type: 'PRECIO_ESPECIAL',
                      parameters: {
                        price: '19.90',
                      },
                      validFrom: '2026-05-01',
                      validTo: '2026-05-15',
                      isActive: true,
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Promoción creada correctamente.',
              headers: {
                Location: {
                  description: 'Ruta relativa del recurso creado.',
                  schema: { type: 'string', example: '/api/promotions/101' },
                },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/PromotionDto' },
                },
              },
            },
            '400': { $ref: '#/components/responses/ValidationOrJsonError' },
            '403': { $ref: '#/components/responses/ForbiddenOrigin' },
            '409': errorResponseRef('Código de promoción duplicado.', {
              duplicateCode: {
                summary: 'Código ya existente',
                value: {
                  code: 'DUPLICATE_CODE',
                  message: 'Ya existe una promoción con el código especificado.',
                },
              },
            }),
            '413': { $ref: '#/components/responses/PayloadTooLarge' },
            '415': { $ref: '#/components/responses/UnsupportedMediaType' },
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
      },
      '/api/promotions/{id}': {
        get: {
          tags: ['Promociones'],
          summary: 'Obtener detalle de una promoción',
          description:
            'Devuelve la promoción por ID incluyendo su token actual `version` necesario para editarla.',
          parameters: [{ $ref: '#/components/parameters/ResourceIdPathParam' }],
          responses: {
            '200': {
              description: 'Detalle de la promoción.',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/PromotionDto' },
                },
              },
            },
            '400': { $ref: '#/components/responses/InvalidPathIdError' },
            '404': { $ref: '#/components/responses/PromotionNotFound' },
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
        put: {
          tags: ['Promociones'],
          summary: 'Editar promoción o cambiar su estado (activar/desactivar)',
          description:
            'Actualiza la promoción verificando `expectedVersion` (`rowversion`) de forma atómica. Los cambios de estado (`ACTIVAR` / `DESACTIVAR`) se realizan por esta misma ruta modificando `isActive` con el token vigente. Consulta `GET /api/promotions/{id}` antes de editar; el valor de `expectedVersion` en los ejemplos es ficticio.',
          parameters: [{ $ref: '#/components/parameters/ResourceIdPathParam' }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UpdatePromotionRequest' },
                examples: {
                  edicionConVersion: {
                    summary: 'Edición con expectedVersion vigente',
                    value: {
                      expectedVersion: '0x00000000000007D1',
                      code: 'PROMO-GRANDE-2026',
                      name: 'Campaña importe alto exacto (actualizada)',
                      category: 'ABARROTES',
                      productCode: null,
                      type: 'MONTO_FIJO',
                      parameters: {
                        amount: '123456789012.34',
                        minimumPurchase: '750.00',
                      },
                      validFrom: '2026-01-01',
                      validTo: '2026-12-31',
                      isActive: true,
                    },
                  },
                  desactivarPromocion: {
                    summary: 'Desactivar promoción conservando sus datos',
                    value: {
                      expectedVersion: '0x00000000000007D2',
                      code: 'PROMO-GRANDE-2026',
                      name: 'Campaña importe alto exacto (actualizada)',
                      category: 'ABARROTES',
                      productCode: null,
                      type: 'MONTO_FIJO',
                      parameters: {
                        amount: '123456789012.34',
                        minimumPurchase: '750.00',
                      },
                      validFrom: '2026-01-01',
                      validTo: '2026-12-31',
                      isActive: false,
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Promoción actualizada con nuevo token `version`.',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/PromotionDto' },
                },
              },
            },
            '400': { $ref: '#/components/responses/ValidationOrJsonError' },
            '403': { $ref: '#/components/responses/ForbiddenOrigin' },
            '404': { $ref: '#/components/responses/PromotionNotFound' },
            '409': errorResponseRef(
              'Conflicto de concurrencia optimista (`VERSION_CONFLICT`) o código duplicado (`DUPLICATE_CODE`).',
              {
                versionConflict: {
                  summary: 'Versión desactualizada (expectedVersion no coincide)',
                  value: {
                    code: 'VERSION_CONFLICT',
                    message:
                      'Conflicto de concurrencia: la promoción fue modificada por otro usuario.',
                  },
                },
                duplicateCode: {
                  summary: 'Código duplicado en otra promoción',
                  value: {
                    code: 'DUPLICATE_CODE',
                    message: 'Ya existe una promoción con el código especificado.',
                  },
                },
              },
            ),
            '413': { $ref: '#/components/responses/PayloadTooLarge' },
            '415': { $ref: '#/components/responses/UnsupportedMediaType' },
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
      },
      '/api/promotions/{id}/history': {
        get: {
          tags: ['Promociones'],
          summary: 'Consultar historial de auditoría de una promoción',
          description:
            'Lista las entradas inmutables registradas en `promocion_historial` (`CREAR`, `ACTUALIZAR`, `ACTIVAR`, `DESACTIVAR`) ordenadas de la más reciente a la más antigua.',
          parameters: [
            { $ref: '#/components/parameters/ResourceIdPathParam' },
            { $ref: '#/components/parameters/SearchQueryParam' },
            {
              name: 'sortBy',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: [...PROMOTION_HISTORY_SORT_FIELDS] },
              description:
                'Campo opcional para ordenar el historial en servidor. Si se omite, ordena por `fecha DESC, id DESC`.',
            },
            { $ref: '#/components/parameters/SortDirQueryParam' },
            { $ref: '#/components/parameters/PageQueryParam' },
            { $ref: '#/components/parameters/PageSizeQueryParam' },
          ],
          responses: {
            '200': {
              description: 'Historial paginado de la promoción.',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/PaginatedPromotionHistory' },
                },
              },
            },
            '400': { $ref: '#/components/responses/InvalidPathIdError' },
            '404': { $ref: '#/components/responses/PromotionNotFound' },
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
      },
      '/api/catalog/products': {
        get: {
          tags: ['Catálogo'],
          summary: 'Listar productos del catálogo ficticio',
          description:
            'Devuelve los productos ficticios disponibles para seleccionar producto objetivo en los formularios (por ejemplo en la mecánica `DOS_POR_UNO`).',
          responses: {
            '200': {
              description: 'Lista de productos del catálogo.',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CatalogProductListResponse' },
                },
              },
            },
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
      },
      '/api/recalculations': {
        get: {
          tags: ['Recálculos'],
          summary: 'Listar ejecuciones de recálculo anteriores y actuales',
          description:
            'Devuelve el historial paginado de ejecuciones de recálculo sin caché (`Cache-Control: no-store`).',
          parameters: [
            { $ref: '#/components/parameters/SearchQueryParam' },
            {
              name: 'sortBy',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: [...RECALCULATION_SORT_FIELDS] },
              description:
                'Campo opcional para ordenar las ejecuciones en servidor. Si se omite, ordena por `id DESC`.',
            },
            { $ref: '#/components/parameters/SortDirQueryParam' },
            { $ref: '#/components/parameters/PageQueryParam' },
            { $ref: '#/components/parameters/PageSizeQueryParam' },
          ],
          responses: {
            '200': {
              description: 'Listado paginado de ejecuciones.',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/PaginatedRecalculationList' },
                },
              },
            },
            '400': { $ref: '#/components/responses/ValidationOrJsonError' },
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
        post: {
          tags: ['Recálculos'],
          summary: 'Iniciar recálculo asíncrono de precios',
          description: [
            'Encola una nueva ejecución en estado `PENDIENTE` bajo bloqueo exclusivo `sp_getapplock` y responde inmediatamente `202 Accepted` con el `id` y la cabecera `Location`.',
            'El código `202` confirma únicamente aceptación en cola, no finalización. El worker independiente reclama la ejecución, simula ~60 s de avance y puede finalizar en `OK` o en `ERROR` de forma esperada (probabilidad normal de fallo `0.2` por ejecución, sin controles públicos para forzar el resultado).',
            'Si ya existe una ejecución en estado `PENDIENTE` o `EN_CURSO`, responde `409 RECALCULATION_CONFLICT` con `activeExecutionId`.',
          ].join(' '),
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/StartRecalculationRequest' },
                examples: {
                  confirmado: {
                    summary: 'Confirmación explícita (cuerpo opcional)',
                    value: { confirmed: true },
                  },
                },
              },
            },
          },
          responses: {
            '202': {
              description:
                'Ejecución encolada en estado `PENDIENTE`. Usar `id` o `location` para consultar progreso.',
              headers: {
                Location: {
                  description: 'Ruta relativa para consultar el estado de la ejecución.',
                  schema: { type: 'string', example: '/api/recalculations/42' },
                },
              },
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/StartRecalculationAcceptedResponse' },
                },
              },
            },
            '400': { $ref: '#/components/responses/ValidationOrJsonError' },
            '403': { $ref: '#/components/responses/ForbiddenOrigin' },
            '409': errorResponseRef('Ya existe un recálculo pendiente o en curso.', {
              recalculationConflict: {
                summary: 'Exclusión global activa',
                value: {
                  code: 'RECALCULATION_CONFLICT',
                  message: 'Ya existe un recálculo pendiente o en curso.',
                  activeExecutionId: 42,
                },
              },
            }),
            '413': { $ref: '#/components/responses/PayloadTooLarge' },
            '415': { $ref: '#/components/responses/UnsupportedMediaType' },
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
      },
      '/api/recalculations/active': {
        get: {
          tags: ['Recálculos'],
          summary: 'Consultar ejecución de recálculo activa',
          description:
            'Indica si existe una ejecución en estado `PENDIENTE` o `EN_CURSO` (`active: true` y su detalle, o `active: false` y `execution: null`).',
          responses: {
            '200': {
              description: 'Estado de ejecución activa.',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ActiveRecalculationResponse' },
                },
              },
            },
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
      },
      '/api/recalculations/{id}': {
        get: {
          tags: ['Recálculos'],
          summary: 'Consultar detalle de una ejecución de recálculo',
          description:
            'Devuelve el estado actual (`PENDIENTE`, `EN_CURSO`, `OK`, `ERROR`), porcentaje de avance, contadores y timestamps UTC de la ejecución. No expone tokens internos de coordinación del worker ni controles privados de simulación.',
          parameters: [{ $ref: '#/components/parameters/ResourceIdPathParam' }],
          responses: {
            '200': {
              description: 'Detalle de la ejecución solicitada.',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/RecalculationDto' },
                  examples: {
                    pendiente: {
                      summary: 'Recálculo recién aceptado (PENDIENTE)',
                      value: {
                        id: 42,
                        status: 'PENDIENTE',
                        progressPercent: 0,
                        initiatedBy: 'consola-operador',
                        createdAt: '2026-12-06T20:00:00.000Z',
                        startedAt: null,
                        finishedAt: null,
                        processedProducts: 0,
                        totalProducts: 120,
                        message: 'Recálculo en cola, esperando worker.',
                        heartbeatAt: null,
                      },
                    },
                    finalizadoError: {
                      summary: 'Fallo simulado esperado (ERROR)',
                      value: {
                        id: 42,
                        status: 'ERROR',
                        progressPercent: 40,
                        initiatedBy: 'consola-operador',
                        createdAt: '2026-12-06T20:00:00.000Z',
                        startedAt: '2026-12-06T20:00:02.000Z',
                        finishedAt: '2026-12-06T20:00:26.000Z',
                        processedProducts: 48,
                        totalProducts: 120,
                        message: 'Error simulado durante el recálculo de precios.',
                        heartbeatAt: '2026-12-06T20:00:26.000Z',
                      },
                    },
                  },
                },
              },
            },
            '400': { $ref: '#/components/responses/InvalidPathIdError' },
            '404': errorResponseRef('La ejecución de recálculo no existe.', {
              recalculationNotFound: {
                summary: 'Ejecución inexistente',
                value: {
                  code: 'RECALCULATION_NOT_FOUND',
                  message: 'La ejecución de recálculo solicitada no existe.',
                },
              },
            }),
            '500': { $ref: '#/components/responses/InternalError' },
          },
        },
      },
      '/api/health': {
        get: {
          tags: ['Salud'],
          summary: 'Comprobación básica de salud del proceso web',
          description:
            'Confirma únicamente que el proceso HTTP de Next.js está activo y puede cargar la configuración de runtime (`appEnv` y marca de tiempo UTC). No comprueba conectividad con SQL Server ni estado del worker.',
          responses: {
            '200': {
              description: 'Proceso web operativo.',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/HealthSnapshot' },
                },
              },
            },
          },
        },
      },
    },
    components: {
      parameters: {
        ResourceIdPathParam: {
          name: 'id',
          in: 'path',
          required: true,
          schema: {
            type: 'integer',
            minimum: 1,
            maximum: 2147483647,
          },
          description: 'Identificador numérico entero positivo del recurso.',
          example: 1,
        },
        PageQueryParam: {
          name: 'page',
          in: 'query',
          required: false,
          schema: {
            type: 'integer',
            minimum: 1,
            default: 1,
          },
          description: 'Número de página (base 1).',
        },
        PageSizeQueryParam: {
          name: 'pageSize',
          in: 'query',
          required: false,
          schema: {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            default: 20,
          },
          description: 'Cantidad de elementos por página (máximo 100).',
        },
        SearchQueryParam: {
          name: 'q',
          in: 'query',
          required: false,
          schema: {
            type: 'string',
            maxLength: 120,
          },
          description: 'Término de búsqueda libre aplicado en servidor (opcional).',
        },
        SortDirQueryParam: {
          name: 'sortDir',
          in: 'query',
          required: false,
          schema: {
            type: 'string',
            enum: [...SORT_DIRECTIONS],
          },
          description: 'Dirección de ordenamiento (`asc` o `desc`).',
        },
      },
      responses: {
        ValidationOrJsonError: errorResponseRef('Datos de entrada o JSON inválidos.', {
          validationError: {
            summary: 'Error de validación de campos',
            value: {
              code: 'VALIDATION_ERROR',
              message: 'La fecha de fin no puede ser anterior a la fecha de inicio.',
              details: [
                {
                  field: 'validTo',
                  message: 'La fecha de fin no puede ser anterior a la fecha de inicio.',
                },
              ],
            },
          },
          invalidJson: {
            summary: 'JSON malformado',
            value: {
              code: 'INVALID_JSON',
              message: 'El cuerpo JSON está malformado.',
            },
          },
        }),
        InvalidPathIdError: errorResponseRef('Identificador de ruta inválido.', {
          invalidId: {
            summary: 'ID no válido',
            value: {
              code: 'VALIDATION_ERROR',
              message: 'El identificador debe ser un entero positivo válido.',
            },
          },
        }),
        ForbiddenOrigin: errorResponseRef('Solicitud rechazada por validación same-origin.', {
          forbiddenOrigin: {
            summary: 'Origen externo no autorizado',
            value: {
              code: 'FORBIDDEN_ORIGIN',
              message: 'Origen no autorizado para ejecutar esta operación.',
            },
          },
        }),
        PromotionNotFound: errorResponseRef('La promoción solicitada no existe.', {
          promotionNotFound: {
            summary: 'Promoción inexistente',
            value: {
              code: 'PROMOTION_NOT_FOUND',
              message: 'La promoción solicitada no existe.',
            },
          },
        }),
        PayloadTooLarge: errorResponseRef('Cuerpo superior al límite permitido (32 KB).', {
          payloadTooLarge: {
            summary: 'Cuerpo demasiado grande',
            value: {
              code: 'PAYLOAD_TOO_LARGE',
              message: 'El cuerpo de la solicitud excede el tamaño máximo permitido.',
            },
          },
        }),
        UnsupportedMediaType: errorResponseRef('Content-Type distinto de application/json.', {
          unsupportedMediaType: {
            summary: 'Media type no soportado',
            value: {
              code: 'UNSUPPORTED_MEDIA_TYPE',
              message: 'El encabezado Content-Type debe ser application/json.',
            },
          },
        }),
        InternalError: errorResponseRef(
          'Error interno inesperado sanitizado (sin detalles SQL ni stack).',
          {
            internalError: {
              summary: 'Error interno sanitizado',
              value: {
                code: 'INTERNAL_ERROR',
                message: 'Ocurrió un error interno inesperado.',
              },
            },
          },
        ),
      },
      schemas: {
        CanonicalDecimal: {
          type: 'string',
          pattern: CANONICAL_DECIMAL_PATTERN,
          description:
            'Cadena decimal canónica sin separadores de miles ni notación científica (hasta 15 enteros y 2 decimales).',
          example: '123456789012.34',
        },
        PositiveDecimal: {
          type: 'string',
          pattern: CANONICAL_DECIMAL_PATTERN,
          description:
            'Cadena decimal canónica estrictamente mayor que 0 (regla validada por Zod y SQL Server).',
          example: '123456789012.34',
        },
        PercentageDecimal: {
          type: 'string',
          pattern: CANONICAL_DECIMAL_PATTERN,
          description:
            'Cadena decimal canónica entre 1.00 y 90.00 inclusive (rango validado por Zod y SQL Server).',
          example: '15.50',
        },
        BusinessDate: {
          type: 'string',
          format: 'date',
          pattern: DATE_YYYY_MM_DD_PATTERN,
          description: 'Fecha de negocio YYYY-MM-DD (calendario real; validTo >= validFrom).',
          example: '2026-12-31',
        },
        HexVersion: {
          type: 'string',
          pattern: HEX_VERSION_PATTERN,
          description:
            'Token opaco de concurrencia optimista (8 bytes ROWVERSION en formato 0x + 16 dígitos hexadecimales).',
          example: '0x00000000000007D1',
        },
        PercentageParameters: {
          type: 'object',
          additionalProperties: false,
          required: ['percentage'],
          properties: {
            percentage: { $ref: '#/components/schemas/PercentageDecimal' },
            capAmount: {
              type: 'string',
              pattern: CANONICAL_DECIMAL_PATTERN,
              nullable: true,
              description: 'Tope máximo opcional de descuento en PEN (positivo).',
            },
          },
        },
        FixedAmountParameters: {
          type: 'object',
          additionalProperties: false,
          required: ['amount', 'minimumPurchase'],
          properties: {
            amount: { $ref: '#/components/schemas/PositiveDecimal' },
            minimumPurchase: {
              $ref: '#/components/schemas/CanonicalDecimal',
              description: 'Compra mínima requerida en PEN (>= 0).',
            },
          },
        },
        TwoForOneParameters: {
          type: 'object',
          additionalProperties: false,
          required: ['productCode'],
          properties: {
            productCode: {
              type: 'string',
              minLength: 1,
              maxLength: 40,
              description: 'Código de producto del catálogo ficticio.',
              example: 'PROD-001',
            },
          },
        },
        SpecialPriceParameters: {
          type: 'object',
          additionalProperties: false,
          required: ['price'],
          properties: {
            price: { $ref: '#/components/schemas/PositiveDecimal' },
          },
        },
        PromotionParametersResponse: {
          oneOf: [
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'percentage'],
              properties: {
                type: { type: 'string', enum: ['PORCENTAJE'] },
                percentage: { $ref: '#/components/schemas/PercentageDecimal' },
                capAmount: {
                  type: 'string',
                  pattern: CANONICAL_DECIMAL_PATTERN,
                  nullable: true,
                },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'amount', 'minimumPurchase'],
              properties: {
                type: { type: 'string', enum: ['MONTO_FIJO'] },
                amount: { $ref: '#/components/schemas/PositiveDecimal' },
                minimumPurchase: { $ref: '#/components/schemas/CanonicalDecimal' },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'productCode'],
              properties: {
                type: { type: 'string', enum: ['DOS_POR_UNO'] },
                productCode: { type: 'string', minLength: 1, maxLength: 40 },
              },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'price'],
              properties: {
                type: { type: 'string', enum: ['PRECIO_ESPECIAL'] },
                price: { $ref: '#/components/schemas/PositiveDecimal' },
              },
            },
          ],
          discriminator: { propertyName: 'type' },
        },
        CreatePromotionRequest: {
          oneOf: [
            buildPromotionRequestVariant(
              'PORCENTAJE',
              '#/components/schemas/PercentageParameters',
              false,
            ),
            buildPromotionRequestVariant(
              'MONTO_FIJO',
              '#/components/schemas/FixedAmountParameters',
              false,
            ),
            buildPromotionRequestVariant(
              'DOS_POR_UNO',
              '#/components/schemas/TwoForOneParameters',
              false,
            ),
            buildPromotionRequestVariant(
              'PRECIO_ESPECIAL',
              '#/components/schemas/SpecialPriceParameters',
              false,
            ),
          ],
          discriminator: { propertyName: 'type' },
        },
        UpdatePromotionRequest: {
          oneOf: [
            buildPromotionRequestVariant(
              'PORCENTAJE',
              '#/components/schemas/PercentageParameters',
              true,
            ),
            buildPromotionRequestVariant(
              'MONTO_FIJO',
              '#/components/schemas/FixedAmountParameters',
              true,
            ),
            buildPromotionRequestVariant(
              'DOS_POR_UNO',
              '#/components/schemas/TwoForOneParameters',
              true,
            ),
            buildPromotionRequestVariant(
              'PRECIO_ESPECIAL',
              '#/components/schemas/SpecialPriceParameters',
              true,
            ),
          ],
          discriminator: { propertyName: 'type' },
        },
        PromotionDto: {
          type: 'object',
          additionalProperties: false,
          required: [
            'id',
            'code',
            'name',
            'category',
            'productCode',
            'type',
            'parameters',
            'validFrom',
            'validTo',
            'isActive',
            'version',
            'updatedBy',
            'updatedAt',
            'validityStatus',
          ],
          properties: {
            id: { type: 'integer', minimum: 1, example: 101 },
            code: { type: 'string', example: 'PROMO-GRANDE-2026' },
            name: { type: 'string', example: 'Campaña importe alto exacto' },
            category: { type: 'string', example: 'ABARROTES' },
            productCode: { type: 'string', nullable: true, example: null },
            type: { type: 'string', enum: [...PROMOTION_TYPES] },
            parameters: { $ref: '#/components/schemas/PromotionParametersResponse' },
            validFrom: { $ref: '#/components/schemas/BusinessDate' },
            validTo: { $ref: '#/components/schemas/BusinessDate' },
            isActive: { type: 'boolean', example: true },
            version: { $ref: '#/components/schemas/HexVersion' },
            updatedBy: { type: 'string', example: 'consola-operador' },
            updatedAt: { type: 'string', format: 'date-time', example: '2026-12-06T20:00:00.000Z' },
            validityStatus: { type: 'string', enum: [...PROMOTION_VALIDITY_STATUSES] },
          },
        },
        PromotionHistoryEntryDto: {
          type: 'object',
          additionalProperties: false,
          required: [
            'id',
            'promotionId',
            'operation',
            'previousValues',
            'newValues',
            'user',
            'occurredAt',
          ],
          properties: {
            id: { type: 'integer', minimum: 1, example: 1 },
            promotionId: { type: 'integer', minimum: 1, example: 101 },
            operation: { type: 'string', enum: [...PROMOTION_OPERATIONS] },
            previousValues: {
              type: 'object',
              nullable: true,
              additionalProperties: true,
              description: 'Snapshot JSON previo de la promoción (`null` en `CREAR`).',
            },
            newValues: {
              type: 'object',
              additionalProperties: true,
              description: 'Snapshot JSON posterior de la promoción en la misma transacción.',
            },
            user: { type: 'string', example: 'consola-operador' },
            occurredAt: {
              type: 'string',
              format: 'date-time',
              example: '2026-12-06T20:00:00.000Z',
            },
          },
        },
        CatalogProductDto: {
          type: 'object',
          additionalProperties: false,
          required: ['code', 'name', 'category', 'referencePrice', 'isActive'],
          properties: {
            code: { type: 'string', example: 'PROD-001' },
            name: { type: 'string', example: 'Café molido clásico 250g' },
            category: { type: 'string', example: 'ABARROTES' },
            referencePrice: { $ref: '#/components/schemas/PositiveDecimal' },
            isActive: { type: 'boolean', example: true },
          },
        },
        CatalogProductListResponse: {
          type: 'object',
          additionalProperties: false,
          required: ['items'],
          properties: {
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/CatalogProductDto' },
            },
          },
        },
        RecalculationDto: {
          type: 'object',
          additionalProperties: false,
          required: [
            'id',
            'status',
            'progressPercent',
            'initiatedBy',
            'createdAt',
            'startedAt',
            'finishedAt',
            'processedProducts',
            'totalProducts',
            'message',
            'heartbeatAt',
          ],
          properties: {
            id: { type: 'integer', minimum: 1, example: 42 },
            status: { type: 'string', enum: [...RECALCULATION_STATUSES] },
            progressPercent: { type: 'integer', minimum: 0, maximum: 100, example: 0 },
            initiatedBy: { type: 'string', example: 'consola-operador' },
            createdAt: { type: 'string', format: 'date-time', example: '2026-12-06T20:00:00.000Z' },
            startedAt: { type: 'string', format: 'date-time', nullable: true, example: null },
            finishedAt: { type: 'string', format: 'date-time', nullable: true, example: null },
            processedProducts: { type: 'integer', minimum: 0, example: 0 },
            totalProducts: { type: 'integer', minimum: 1, example: 120 },
            message: {
              type: 'string',
              nullable: true,
              example: 'Recálculo en cola, esperando worker.',
            },
            heartbeatAt: { type: 'string', format: 'date-time', nullable: true, example: null },
          },
        },
        StartRecalculationRequest: {
          type: 'object',
          additionalProperties: false,
          properties: {
            confirmed: {
              type: 'boolean',
              enum: [true],
              description: 'Confirmación opcional del operador.',
            },
          },
        },
        StartRecalculationAcceptedResponse: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'status', 'location', 'execution'],
          properties: {
            id: { type: 'integer', minimum: 1, example: 42 },
            status: { type: 'string', enum: ['PENDIENTE'] },
            location: { type: 'string', example: '/api/recalculations/42' },
            execution: { $ref: '#/components/schemas/RecalculationDto' },
          },
        },
        ActiveRecalculationResponse: {
          type: 'object',
          additionalProperties: false,
          required: ['active', 'execution'],
          properties: {
            active: { type: 'boolean', example: false },
            execution: {
              type: 'object',
              nullable: true,
              additionalProperties: false,
              required: [
                'id',
                'status',
                'progressPercent',
                'initiatedBy',
                'createdAt',
                'startedAt',
                'finishedAt',
                'processedProducts',
                'totalProducts',
                'message',
                'heartbeatAt',
              ],
              properties: {
                id: { type: 'integer', minimum: 1, example: 42 },
                status: { type: 'string', enum: [...RECALCULATION_STATUSES] },
                progressPercent: { type: 'integer', minimum: 0, maximum: 100, example: 0 },
                initiatedBy: { type: 'string', example: 'consola-operador' },
                createdAt: { type: 'string', format: 'date-time' },
                startedAt: { type: 'string', format: 'date-time', nullable: true },
                finishedAt: { type: 'string', format: 'date-time', nullable: true },
                processedProducts: { type: 'integer', minimum: 0 },
                totalProducts: { type: 'integer', minimum: 1 },
                message: { type: 'string', nullable: true },
                heartbeatAt: { type: 'string', format: 'date-time', nullable: true },
              },
            },
          },
        },
        HealthSnapshot: {
          type: 'object',
          additionalProperties: false,
          required: ['status', 'appEnv', 'timestamp'],
          properties: {
            status: { type: 'string', enum: ['ok'] },
            appEnv: { type: 'string', enum: [...APP_ENV_VALUES] },
            timestamp: { type: 'string', format: 'date-time', example: '2026-12-06T20:00:00.000Z' },
          },
        },
        PaginatedPromotionList: {
          type: 'object',
          additionalProperties: false,
          required: ['items', 'page', 'pageSize', 'total', 'totalPages'],
          properties: {
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/PromotionDto' },
            },
            page: { type: 'integer', minimum: 1, example: 1 },
            pageSize: { type: 'integer', minimum: 1, maximum: 100, example: 20 },
            total: { type: 'integer', minimum: 0, example: 5 },
            totalPages: { type: 'integer', minimum: 0, example: 1 },
          },
        },
        PaginatedPromotionHistory: {
          type: 'object',
          additionalProperties: false,
          required: ['items', 'page', 'pageSize', 'total', 'totalPages'],
          properties: {
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/PromotionHistoryEntryDto' },
            },
            page: { type: 'integer', minimum: 1, example: 1 },
            pageSize: { type: 'integer', minimum: 1, maximum: 100, example: 20 },
            total: { type: 'integer', minimum: 0, example: 1 },
            totalPages: { type: 'integer', minimum: 0, example: 1 },
          },
        },
        PaginatedRecalculationList: {
          type: 'object',
          additionalProperties: false,
          required: ['items', 'page', 'pageSize', 'total', 'totalPages'],
          properties: {
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/RecalculationDto' },
            },
            page: { type: 'integer', minimum: 1, example: 1 },
            pageSize: { type: 'integer', minimum: 1, maximum: 100, example: 20 },
            total: { type: 'integer', minimum: 0, example: 2 },
            totalPages: { type: 'integer', minimum: 0, example: 1 },
          },
        },
        ApiErrorDetail: {
          type: 'object',
          additionalProperties: false,
          required: ['field', 'message'],
          properties: {
            field: { type: 'string', example: 'validTo' },
            message: {
              type: 'string',
              example: 'La fecha de fin no puede ser anterior a la fecha de inicio.',
            },
          },
        },
        ApiErrorPayload: {
          type: 'object',
          additionalProperties: false,
          required: ['code', 'message'],
          properties: {
            code: { type: 'string', enum: [...API_ERROR_CODES] },
            message: { type: 'string', example: 'Los datos enviados no son válidos.' },
            activeExecutionId: {
              type: 'integer',
              minimum: 1,
              description: 'Presente en respuestas 409 RECALCULATION_CONFLICT.',
            },
            details: {
              type: 'array',
              items: { $ref: '#/components/schemas/ApiErrorDetail' },
            },
          },
        },
      },
    },
  };
}
