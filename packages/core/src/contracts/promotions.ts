import type {
  PromotionOperation,
  PromotionType,
  PromotionValidityStatus,
} from '../promotions/domain/schemas.js';

export type PromotionParameters =
  | {
      readonly type: 'PORCENTAJE';
      readonly percentage: string;
      readonly capAmount?: string | null;
    }
  | {
      readonly type: 'MONTO_FIJO';
      readonly amount: string;
      readonly minimumPurchase: string;
    }
  | {
      readonly type: 'DOS_POR_UNO';
      readonly productCode: string;
    }
  | {
      readonly type: 'PRECIO_ESPECIAL';
      readonly price: string;
    };

export interface PromotionDto {
  readonly id: number;
  readonly code: string;
  readonly name: string;
  readonly category: string;
  readonly productCode: string | null;
  readonly type: PromotionType;
  readonly parameters: PromotionParameters;
  readonly validFrom: string;
  readonly validTo: string;
  readonly isActive: boolean;
  readonly version: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
  readonly validityStatus: PromotionValidityStatus;
}

export interface PromotionHistoryEntryDto {
  readonly id: number;
  readonly promotionId: number;
  readonly operation: PromotionOperation;
  readonly previousValues: Record<string, unknown> | null;
  readonly newValues: Record<string, unknown>;
  readonly user: string;
  readonly occurredAt: string;
}

export interface CatalogProductDto {
  readonly code: string;
  readonly name: string;
  readonly category: string;
  readonly referencePrice: string;
  readonly isActive: boolean;
}

export interface PaginatedResult<T> {
  readonly items: readonly T[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  readonly totalPages: number;
}
