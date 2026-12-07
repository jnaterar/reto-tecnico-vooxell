import { z } from 'zod';
import {
  PROMOTION_CATEGORIES,
  PROMOTION_TYPES,
  businessDateSchema,
  canonicalDecimalSchema,
  percentageDecimalSchema,
  positiveDecimalSchema,
  type CreatePromotionInput,
  type PromotionCategory,
  type PromotionDto,
  type PromotionParameters,
  type PromotionType,
  type UpdatePromotionInput,
} from '@promotion-console/core/contracts';

export interface PromotionFormValues {
  code: string;
  name: string;
  category: PromotionCategory;
  productCode: string;
  type: PromotionType;
  percentage: string;
  capAmount: string;
  amount: string;
  minimumPurchase: string;
  twoForOneProductCode: string;
  price: string;
  validFrom: string;
  validTo: string;
  isActive: boolean;
}

export const promotionFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, 'El código es obligatorio.')
      .max(40, 'El código no puede exceder 40 caracteres.'),
    name: z
      .string()
      .trim()
      .min(1, 'El nombre es obligatorio.')
      .max(120, 'El nombre no puede exceder 120 caracteres.'),
    category: z.enum(PROMOTION_CATEGORIES, {
      error: 'Selecciona una categoría válida.',
    }),
    productCode: z.string().trim().max(40, 'El código de producto no puede exceder 40 caracteres.'),
    type: z.enum(PROMOTION_TYPES, {
      error: 'Selecciona un tipo de mecánica válido.',
    }),
    percentage: z.string(),
    capAmount: z.string(),
    amount: z.string(),
    minimumPurchase: z.string(),
    twoForOneProductCode: z.string(),
    price: z.string(),
    validFrom: businessDateSchema,
    validTo: businessDateSchema,
    isActive: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.validTo < values.validFrom) {
      ctx.addIssue({
        code: 'custom',
        path: ['validTo'],
        message: 'La fecha de fin no puede ser anterior a la fecha de inicio.',
      });
    }

    if (values.type === 'PORCENTAJE') {
      const pctResult = percentageDecimalSchema.safeParse(values.percentage.trim());
      if (!pctResult.success) {
        ctx.addIssue({
          code: 'custom',
          path: ['percentage'],
          message:
            pctResult.error.issues[0]?.message ?? 'El porcentaje debe estar entre 1.00 y 90.00.',
        });
      }

      const capTrimmed = values.capAmount.trim();
      if (capTrimmed.length > 0) {
        const capResult = positiveDecimalSchema.safeParse(capTrimmed);
        if (!capResult.success) {
          ctx.addIssue({
            code: 'custom',
            path: ['capAmount'],
            message:
              capResult.error.issues[0]?.message ?? 'El tope debe ser un importe mayor que 0.',
          });
        }
      }
      return;
    }

    if (values.type === 'MONTO_FIJO') {
      const amtResult = positiveDecimalSchema.safeParse(values.amount.trim());
      if (!amtResult.success) {
        ctx.addIssue({
          code: 'custom',
          path: ['amount'],
          message: amtResult.error.issues[0]?.message ?? 'El monto debe ser mayor que 0.',
        });
      }

      const minResult = canonicalDecimalSchema.safeParse(values.minimumPurchase.trim());
      if (!minResult.success) {
        ctx.addIssue({
          code: 'custom',
          path: ['minimumPurchase'],
          message:
            minResult.error.issues[0]?.message ??
            'La compra mínima debe ser un decimal válido mayor o igual a 0.',
        });
      }
      return;
    }

    if (values.type === 'DOS_POR_UNO') {
      const prod = values.twoForOneProductCode.trim();
      if (prod.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['twoForOneProductCode'],
          message: 'Selecciona el producto del catálogo para la mecánica 2x1.',
        });
      }
      return;
    }

    if (values.type === 'PRECIO_ESPECIAL') {
      const priceResult = positiveDecimalSchema.safeParse(values.price.trim());
      if (!priceResult.success) {
        ctx.addIssue({
          code: 'custom',
          path: ['price'],
          message:
            priceResult.error.issues[0]?.message ?? 'El precio especial debe ser mayor que 0.',
        });
      }
    }
  });

export function getDefaultCreateFormValues(todayLima: string): PromotionFormValues {
  return {
    code: '',
    name: '',
    category: 'ABARROTES',
    productCode: '',
    type: 'PORCENTAJE',
    percentage: '',
    capAmount: '',
    amount: '',
    minimumPurchase: '',
    twoForOneProductCode: '',
    price: '',
    validFrom: todayLima,
    validTo: todayLima,
    isActive: true,
  };
}

export function promotionDtoToFormValues(dto: PromotionDto): PromotionFormValues {
  const category = PROMOTION_CATEGORIES.includes(dto.category as PromotionCategory)
    ? (dto.category as PromotionCategory)
    : 'ABARROTES';

  return {
    code: dto.code,
    name: dto.name,
    category,
    productCode: dto.productCode ?? '',
    type: dto.type,
    percentage: dto.parameters.type === 'PORCENTAJE' ? dto.parameters.percentage : '',
    capAmount: dto.parameters.type === 'PORCENTAJE' ? (dto.parameters.capAmount ?? '') : '',
    amount: dto.parameters.type === 'MONTO_FIJO' ? dto.parameters.amount : '',
    minimumPurchase: dto.parameters.type === 'MONTO_FIJO' ? dto.parameters.minimumPurchase : '',
    twoForOneProductCode: dto.parameters.type === 'DOS_POR_UNO' ? dto.parameters.productCode : '',
    price: dto.parameters.type === 'PRECIO_ESPECIAL' ? dto.parameters.price : '',
    validFrom: dto.validFrom,
    validTo: dto.validTo,
    isActive: dto.isActive,
  };
}

function buildParametersFromForm(values: PromotionFormValues): PromotionParameters {
  if (values.type === 'PORCENTAJE') {
    const capTrimmed = values.capAmount.trim();
    return {
      type: 'PORCENTAJE',
      percentage: values.percentage.trim(),
      capAmount: capTrimmed.length > 0 ? capTrimmed : null,
    };
  }
  if (values.type === 'MONTO_FIJO') {
    return {
      type: 'MONTO_FIJO',
      amount: values.amount.trim(),
      minimumPurchase: values.minimumPurchase.trim(),
    };
  }
  if (values.type === 'DOS_POR_UNO') {
    return {
      type: 'DOS_POR_UNO',
      productCode: values.twoForOneProductCode.trim().toUpperCase(),
    };
  }
  return {
    type: 'PRECIO_ESPECIAL',
    price: values.price.trim(),
  };
}

export function buildCreatePromotionPayload(values: PromotionFormValues): CreatePromotionInput {
  const parameters = buildParametersFromForm(values);
  const normalizedProduct =
    values.type === 'DOS_POR_UNO'
      ? values.twoForOneProductCode.trim().toUpperCase()
      : values.productCode.trim().toUpperCase() || null;

  return {
    code: values.code.trim().toUpperCase(),
    name: values.name.trim(),
    category: values.category,
    productCode: normalizedProduct,
    validFrom: values.validFrom,
    validTo: values.validTo,
    isActive: values.isActive,
    ...(parameters.type === 'PORCENTAJE'
      ? {
          type: 'PORCENTAJE',
          parameters: {
            percentage: parameters.percentage,
            capAmount: parameters.capAmount ?? null,
          },
        }
      : parameters.type === 'MONTO_FIJO'
        ? {
            type: 'MONTO_FIJO',
            parameters: {
              amount: parameters.amount,
              minimumPurchase: parameters.minimumPurchase,
            },
          }
        : parameters.type === 'DOS_POR_UNO'
          ? {
              type: 'DOS_POR_UNO',
              parameters: {
                productCode: parameters.productCode,
              },
            }
          : {
              type: 'PRECIO_ESPECIAL',
              parameters: {
                price: parameters.price,
              },
            }),
  };
}

export function buildUpdatePromotionPayload(
  values: PromotionFormValues,
  expectedVersion: string,
): UpdatePromotionInput {
  return {
    ...buildCreatePromotionPayload(values),
    expectedVersion,
  };
}
