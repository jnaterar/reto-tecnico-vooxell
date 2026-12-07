import { describe, expect, it } from 'vitest';
import { loadSqlConfig } from '../../config/index.js';
import {
  createPromotionSchema,
  hexVersionSchema,
  listPromotionsQuerySchema,
  updatePromotionSchema,
} from './schemas.js';

describe('Validación Zod de promociones', () => {
  it('acepta las 4 mecánicas válidas con decimales canónicos y normaliza código', () => {
    const pct = createPromotionSchema.parse({
      code: ' promo-pct ',
      name: 'Descuento 15%',
      category: 'abarrotes',
      type: 'PORCENTAJE',
      parameters: { percentage: '15.00', capAmount: '25.50' },
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      isActive: true,
    });
    expect(pct.code).toBe('PROMO-PCT');
    expect(pct.category).toBe('ABARROTES');

    const fixed = createPromotionSchema.parse({
      code: 'PROMO-FIJO',
      name: 'Fijo 5',
      category: 'LACTEOS',
      type: 'MONTO_FIJO',
      parameters: { amount: '5.00', minimumPurchase: '0' },
      validFrom: '2026-01-01',
      validTo: '2026-01-01',
    });
    expect(fixed.isActive).toBe(true);

    const twoForOne = createPromotionSchema.parse({
      code: 'PROMO-2X1',
      name: '2x1 Gaseosa',
      category: 'BEBIDAS',
      productCode: 'prod-gaseosa-3l',
      type: 'DOS_POR_UNO',
      parameters: { productCode: 'PROD-GASEOSA-3L' },
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    });
    expect(twoForOne.productCode).toBe('PROD-GASEOSA-3L');

    const special = createPromotionSchema.parse({
      code: 'PROMO-ESP',
      name: 'Precio especial',
      category: 'LIMPIEZA',
      type: 'PRECIO_ESPECIAL',
      parameters: { price: '12.90' },
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    });
    expect(special.type).toBe('PRECIO_ESPECIAL');
  });

  it('rechaza decimales con >2 dígitos, notación científica, fechas imposibles y tokens inválidos', () => {
    for (const badDecimal of ['1.00001', '10.000001', '1.23456', '1e1', '01.50', '-5', '10.']) {
      expect(() =>
        createPromotionSchema.parse({
          code: 'BAD-DEC',
          name: 'Bad',
          category: 'ABARROTES',
          type: 'PRECIO_ESPECIAL',
          parameters: { price: badDecimal },
          validFrom: '2026-01-01',
          validTo: '2026-12-31',
        }),
      ).toThrow();
    }

    expect(() =>
      createPromotionSchema.parse({
        code: 'BAD-DATE',
        name: 'Bad Date',
        category: 'ABARROTES',
        type: 'PRECIO_ESPECIAL',
        parameters: { price: '10.00' },
        validFrom: '2026-02-30',
        validTo: '2026-03-01',
      }),
    ).toThrow();

    expect(() =>
      createPromotionSchema.parse({
        code: 'BAD-RANGE',
        name: 'Bad Range',
        category: 'ABARROTES',
        type: 'PRECIO_ESPECIAL',
        parameters: { price: '10.00' },
        validFrom: '2026-05-10',
        validTo: '2026-05-01',
      }),
    ).toThrow();

    expect(hexVersionSchema.parse('0x00000000000007eb')).toBe('0x00000000000007EB');
    expect(() => hexVersionSchema.parse('0x1234')).toThrow();
    expect(() =>
      updatePromotionSchema.parse({
        expectedVersion: 'invalid',
        code: 'A',
        name: 'A',
        category: 'ABARROTES',
        type: 'PRECIO_ESPECIAL',
        parameters: { price: '10.00' },
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        isActive: true,
      }),
    ).toThrow();
  });

  it('valida paginación y rechaza sa en loadSqlConfig', () => {
    const query = listPromotionsQuerySchema.parse({});
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(20);
    expect(() => listPromotionsQuerySchema.parse({ pageSize: 101 })).toThrow();

    expect(() =>
      loadSqlConfig({
        APP_ENV: 'local',
        NODE_ENV: 'development',
        MSSQL_RUNTIME_USER: 'sa',
        MSSQL_RUNTIME_PASSWORD: 'Secret123!',
      }),
    ).toThrow(/no puede ser sa/);
  });
});
