export const RECALCULATION_STATUSES = ['PENDIENTE', 'EN_CURSO', 'OK', 'ERROR'] as const;
export type RecalculationStatus = (typeof RECALCULATION_STATUSES)[number];

export interface RecalculationDto {
  readonly id: number;
  readonly status: RecalculationStatus;
  readonly progressPercent: number;
  readonly initiatedBy: string;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly processedProducts: number;
  readonly totalProducts: number;
  readonly message: string | null;
  readonly heartbeatAt: string | null;
}

export interface ActiveRecalculationResponse {
  readonly active: boolean;
  readonly execution: RecalculationDto | null;
}

export interface StartRecalculationAcceptedResponse {
  readonly id: number;
  readonly status: RecalculationStatus;
  readonly location: string;
  readonly execution: RecalculationDto;
}
