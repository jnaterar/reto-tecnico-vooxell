import { z } from 'zod';

export const PROMOTION_TYPES = [
  'PORCENTAJE',
  'MONTO_FIJO',
  'DOS_POR_UNO',
  'PRECIO_ESPECIAL',
] as const;
export type PromotionType = (typeof PROMOTION_TYPES)[number];

export const PROMOTION_CATEGORIES = [
  'ABARROTES',
  'BEBIDAS',
  'LACTEOS',
  'LIMPIEZA',
  'CUIDADO_PERSONAL',
] as const;
export type PromotionCategory = (typeof PROMOTION_CATEGORIES)[number];

export const PROMOTION_VALIDITY_STATUSES = ['VIGENTE', 'FUTURA', 'VENCIDA'] as const;
export type PromotionValidityStatus = (typeof PROMOTION_VALIDITY_STATUSES)[number];

export const PROMOTION_OPERATIONS = ['CREAR', 'ACTUALIZAR', 'ACTIVAR', 'DESACTIVAR'] as const;
export type PromotionOperation = (typeof PROMOTION_OPERATIONS)[number];

const CANONICAL_DECIMAL_REGEX = /^(0|[1-9]\d{0,14})(\.\d{1,2})?$/;
const DATE_YYYY_MM_DD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const HEX_VERSION_REGEX = /^0x[0-9a-fA-F]{16}$/;

function isValidCalendarDate(value: string): boolean {
  if (!DATE_YYYY_MM_DD_REGEX.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() + 1 === month &&
    probe.getUTCDate() === day
  );
}

/**
 * Compara dos cadenas decimales canónicas ya validadas usando aritmética entera en centavos.
 */
export function compareCanonicalDecimals(a: string, b: string): number {
  const toCents = (raw: string): bigint => {
    const [intPart = '0', fracPart = ''] = raw.split('.');
    return BigInt(intPart) * 100n + BigInt(fracPart.padEnd(2, '0'));
  };
  const diff = toCents(a) - toCents(b);
  if (diff < 0n) return -1;
  if (diff > 0n) return 1;
  return 0;
}

export const canonicalDecimalSchema = z
  .string({ error: 'Debe ser una cadena decimal canónica.' })
  .regex(CANONICAL_DECIMAL_REGEX, {
    message: 'Debe ser una cadena decimal canónica con hasta 2 decimales (ej. "15.00").',
  });

export const positiveDecimalSchema = canonicalDecimalSchema.refine(
  (val) => compareCanonicalDecimals(val, '0') > 0,
  { message: 'El importe debe ser mayor que 0.' },
);

export const percentageDecimalSchema = canonicalDecimalSchema.refine(
  (val) => compareCanonicalDecimals(val, '1') >= 0 && compareCanonicalDecimals(val, '90') <= 0,
  { message: 'El porcentaje debe estar entre 1.00 y 90.00.' },
);

export const businessDateSchema = z
  .string({ error: 'La fecha debe tener formato YYYY-MM-DD.' })
  .refine(isValidCalendarDate, {
    message: 'Fecha inválida; utilice el formato YYYY-MM-DD.',
  });

export const hexVersionSchema = z
  .string({ error: 'La versión esperada (rowversion) es obligatoria.' })
  .regex(HEX_VERSION_REGEX, {
    message: 'expectedVersion debe ser un token hexadecimal 0x seguido de 16 dígitos.',
  })
  .transform((val) => `0x${val.slice(2).toUpperCase()}`);

export const percentageParametersSchema = z
  .object({
    percentage: percentageDecimalSchema,
    capAmount: positiveDecimalSchema.nullable().optional(),
  })
  .strict();

export const fixedAmountParametersSchema = z
  .object({
    amount: positiveDecimalSchema,
    minimumPurchase: canonicalDecimalSchema,
  })
  .strict();

export const twoForOneParametersSchema = z
  .object({
    productCode: z.string().trim().min(1, 'El código de producto es obligatorio.').max(40),
  })
  .strict();

export const specialPriceParametersSchema = z
  .object({
    price: positiveDecimalSchema,
  })
  .strict();

const basePromotionSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'El código es obligatorio.')
    .max(40, 'El código no puede exceder 40 caracteres.')
    .transform((val) => val.toUpperCase()),
  name: z
    .string()
    .trim()
    .min(1, 'El nombre es obligatorio.')
    .max(120, 'El nombre no puede exceder 120 caracteres.'),
  category: z
    .string()
    .trim()
    .min(1, 'La categoría es obligatoria.')
    .max(60, 'La categoría no puede exceder 60 caracteres.')
    .transform((val) => val.toUpperCase()),
  productCode: z
    .string()
    .trim()
    .max(40, 'El código de producto no puede exceder 40 caracteres.')
    .transform((val) => (val.length === 0 ? null : val.toUpperCase()))
    .nullable()
    .optional()
    .transform((val) => val ?? null),
  validFrom: businessDateSchema,
  validTo: businessDateSchema,
  isActive: z.boolean().default(true),
});

const typedPromotionVariantSchema = z.discriminatedUnion('type', [
  basePromotionSchema.extend({
    type: z.literal('PORCENTAJE'),
    parameters: percentageParametersSchema,
  }),
  basePromotionSchema.extend({
    type: z.literal('MONTO_FIJO'),
    parameters: fixedAmountParametersSchema,
  }),
  basePromotionSchema.extend({
    type: z.literal('DOS_POR_UNO'),
    parameters: twoForOneParametersSchema,
  }),
  basePromotionSchema.extend({
    type: z.literal('PRECIO_ESPECIAL'),
    parameters: specialPriceParametersSchema,
  }),
]);

function validatePromotionCrossFields(
  data: z.infer<typeof typedPromotionVariantSchema>,
  ctx: z.RefinementCtx,
): void {
  if (data.validTo < data.validFrom) {
    ctx.addIssue({
      code: 'custom',
      path: ['validTo'],
      message: 'La fecha de fin no puede ser anterior a la fecha de inicio.',
    });
  }

  if (data.type === 'DOS_POR_UNO') {
    const paramProduct = data.parameters.productCode.trim().toUpperCase();
    if (!data.productCode || data.productCode !== paramProduct) {
      ctx.addIssue({
        code: 'custom',
        path: ['productCode'],
        message: 'En DOS_POR_UNO, productCode debe coincidir con parameters.productCode.',
      });
    }
  }
}

export const createPromotionSchema = typedPromotionVariantSchema.superRefine(
  validatePromotionCrossFields,
);

export const updatePromotionSchema = z
  .discriminatedUnion('type', [
    basePromotionSchema.extend({
      expectedVersion: hexVersionSchema,
      type: z.literal('PORCENTAJE'),
      parameters: percentageParametersSchema,
    }),
    basePromotionSchema.extend({
      expectedVersion: hexVersionSchema,
      type: z.literal('MONTO_FIJO'),
      parameters: fixedAmountParametersSchema,
    }),
    basePromotionSchema.extend({
      expectedVersion: hexVersionSchema,
      type: z.literal('DOS_POR_UNO'),
      parameters: twoForOneParametersSchema,
    }),
    basePromotionSchema.extend({
      expectedVersion: hexVersionSchema,
      type: z.literal('PRECIO_ESPECIAL'),
      parameters: specialPriceParametersSchema,
    }),
  ])
  .superRefine(validatePromotionCrossFields);

export const SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export const PROMOTION_SORT_FIELDS = [
  'code',
  'categoryName',
  'validFrom',
  'active',
  'updatedAt',
] as const;
export type PromotionSortField = (typeof PROMOTION_SORT_FIELDS)[number];

export const PROMOTION_HISTORY_SORT_FIELDS = ['createdAt', 'actionType'] as const;
export type PromotionHistorySortField = (typeof PROMOTION_HISTORY_SORT_FIELDS)[number];

export const RECALCULATION_SORT_FIELDS = ['id', 'status', 'progressPct', 'startedAt'] as const;
export type RecalculationSortField = (typeof RECALCULATION_SORT_FIELDS)[number];

const searchQuerySchema = z
  .string()
  .trim()
  .max(120, 'q no puede exceder 120 caracteres.')
  .transform((val) => (val.length === 0 ? undefined : val))
  .optional();

export const listPromotionsQuerySchema = z.object({
  category: z
    .string()
    .trim()
    .max(60)
    .transform((val) => (val.length === 0 ? undefined : val.toUpperCase()))
    .optional(),
  type: z.enum(PROMOTION_TYPES).optional(),
  status: z.enum(['ACTIVA', 'INACTIVA']).optional(),
  validity: z.enum(PROMOTION_VALIDITY_STATUSES).optional(),
  q: searchQuerySchema,
  sortBy: z.enum(PROMOTION_SORT_FIELDS).optional(),
  sortDir: z.enum(SORT_DIRECTIONS).optional(),
  page: z.coerce.number().int().min(1, 'page debe ser mayor o igual a 1.').default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1, 'pageSize debe ser mayor o igual a 1.')
    .max(100, 'pageSize no puede exceder 100.')
    .default(20),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'page debe ser mayor o igual a 1.').default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1, 'pageSize debe ser mayor o igual a 1.')
    .max(100, 'pageSize no puede exceder 100.')
    .default(20),
});

export const listPromotionHistoryQuerySchema = paginationQuerySchema.extend({
  q: searchQuerySchema,
  sortBy: z.enum(PROMOTION_HISTORY_SORT_FIELDS).optional(),
  sortDir: z.enum(SORT_DIRECTIONS).optional(),
});

export const listRecalculationsQuerySchema = paginationQuerySchema.extend({
  q: searchQuerySchema,
  sortBy: z.enum(RECALCULATION_SORT_FIELDS).optional(),
  sortDir: z.enum(SORT_DIRECTIONS).optional(),
});

export type CreatePromotionInput = z.infer<typeof createPromotionSchema>;
export type UpdatePromotionInput = z.infer<typeof updatePromotionSchema>;
export type ListPromotionsQuery = z.infer<typeof listPromotionsQuerySchema>;
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type ListPromotionHistoryQuery = z.infer<typeof listPromotionHistoryQuerySchema>;
export type ListRecalculationsQuery = z.infer<typeof listRecalculationsQuerySchema>;
