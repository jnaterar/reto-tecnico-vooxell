export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'INVALID_JSON',
  'UNSUPPORTED_MEDIA_TYPE',
  'PAYLOAD_TOO_LARGE',
  'FORBIDDEN_ORIGIN',
  'PROMOTION_NOT_FOUND',
  'DUPLICATE_CODE',
  'VERSION_CONFLICT',
  'RECALCULATION_NOT_FOUND',
  'RECALCULATION_CONFLICT',
  'INTERNAL_ERROR',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface ApiErrorPayload {
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly activeExecutionId?: number;
  readonly details?: readonly { readonly field: string; readonly message: string }[];
}

export class DomainError extends Error {
  public readonly code: ApiErrorCode;
  public readonly statusCode: number;
  public readonly activeExecutionId?: number;
  public readonly details?: readonly { readonly field: string; readonly message: string }[];

  public constructor(
    code: ApiErrorCode,
    statusCode: number,
    message: string,
    details?: readonly { readonly field: string; readonly message: string }[],
    activeExecutionId?: number,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.activeExecutionId = activeExecutionId;
  }
}

export class ValidationError extends DomainError {
  public constructor(
    message: string,
    details?: readonly { readonly field: string; readonly message: string }[],
  ) {
    super('VALIDATION_ERROR', 400, message, details);
  }
}

export class PromotionNotFoundError extends DomainError {
  public constructor(message = 'La promoción solicitada no existe.') {
    super('PROMOTION_NOT_FOUND', 404, message);
  }
}

export class DuplicatePromotionCodeError extends DomainError {
  public constructor(message = 'Ya existe una promoción con el código especificado.') {
    super('DUPLICATE_CODE', 409, message);
  }
}

export class VersionConflictError extends DomainError {
  public constructor(
    message = 'Conflicto de concurrencia: la promoción fue modificada por otro usuario.',
  ) {
    super('VERSION_CONFLICT', 409, message);
  }
}

export class RecalculationNotFoundError extends DomainError {
  public constructor(message = 'La ejecución de recálculo solicitada no existe.') {
    super('RECALCULATION_NOT_FOUND', 404, message);
  }
}

export class RecalculationConflictError extends DomainError {
  public constructor(
    activeExecutionId: number,
    message = 'Ya existe un recálculo pendiente o en curso.',
  ) {
    super('RECALCULATION_CONFLICT', 409, message, undefined, activeExecutionId);
  }
}
