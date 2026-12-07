import type {
  PromotionCategory,
  PromotionOperation,
  PromotionParameters,
  PromotionType,
  PromotionValidityStatus,
  RecalculationStatus,
} from '@promotion-console/core/contracts';
import type { StatusBadgeTone } from '@promotion-console/ui-kit';

const DECIMAL_SPLIT_REGEX = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Formatea una cadena decimal canónica en PEN (S/) usando manipulación exacta de cadenas
 * sin convertir a Number para evitar pérdida de precisión en importes grandes.
 */
export function formatPenAmount(canonicalDecimal: string): string {
  const trimmed = canonicalDecimal.trim();
  const match = DECIMAL_SPLIT_REGEX.exec(trimmed);
  if (!match) {
    return `S/ ${trimmed}`;
  }
  const intPart = match[1] ?? '0';
  const fracPart = (match[2] ?? '').padEnd(2, '0');
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `S/ ${groupedInt}.${fracPart}`;
}

export function formatPercentage(canonicalDecimal: string): string {
  const trimmed = canonicalDecimal.trim();
  const match = DECIMAL_SPLIT_REGEX.exec(trimmed);
  if (!match) {
    return `${trimmed} %`;
  }
  const intPart = match[1] ?? '0';
  const fracPart = (match[2] ?? '').padEnd(2, '0');
  return `${intPart}.${fracPart} %`;
}

export function formatBusinessDate(dateYyyyMmDd: string): string {
  const parts = dateYyyyMmDd.split('-');
  if (parts.length !== 3) {
    return dateYyyyMmDd;
  }
  const [year, month, day] = parts;
  return `${day}/${month}/${year}`;
}

export function formatCompactBusinessDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) {
    return isoDate;
  }
  const [year, month, day] = parts;
  return `${day}-${month}-${year}`;
}

const limaDateTimeFormatter = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function formatDateTimeLima(isoUtc: string | null): string {
  if (!isoUtc) {
    return '—';
  }
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) {
    return isoUtc;
  }
  return `${limaDateTimeFormatter.format(parsed)} (PET)`;
}

const limaCompactDateTimeFormatter = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatCompactDateTimeLima(isoUtc: string | null): string {
  if (!isoUtc) {
    return '—';
  }
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) {
    return isoUtc;
  }
  const parts = limaCompactDateTimeFormatter.formatToParts(parsed);
  const getPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  const day = getPart('day');
  const month = getPart('month');
  const year = getPart('year');
  const hour = getPart('hour');
  const minute = getPart('minute');
  return `${day}-${month}-${year} ${hour}:${minute}`;
}

const limaCleanDateTimeFormatter = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function formatCleanDateTimeLima(isoUtc: string | null): string {
  if (!isoUtc) {
    return '—';
  }
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }
  const parts = limaCleanDateTimeFormatter.formatToParts(parsed);
  const getPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  const day = getPart('day');
  const month = getPart('month');
  const year = getPart('year');
  const hour = getPart('hour');
  const minute = getPart('minute');
  const second = getPart('second');
  return `${day}-${month}-${year} ${hour}:${minute}:${second}`;
}

export const PROMOTION_CATEGORY_LABELS: Record<PromotionCategory, string> = {
  ABARROTES: 'Abarrotes',
  BEBIDAS: 'Bebidas',
  LACTEOS: 'Lácteos',
  LIMPIEZA: 'Limpieza',
  CUIDADO_PERSONAL: 'Cuidado personal',
};

export const PROMOTION_TYPE_LABELS: Record<PromotionType, string> = {
  PORCENTAJE: 'Porcentaje',
  MONTO_FIJO: 'Monto fijo',
  DOS_POR_UNO: '2 x 1',
  PRECIO_ESPECIAL: 'Precio especial',
};

export const PROMOTION_VALIDITY_LABELS: Record<PromotionValidityStatus, string> = {
  VIGENTE: 'Vigente',
  FUTURA: 'Futura',
  VENCIDA: 'Vencida',
};

export const PROMOTION_VALIDITY_TONES: Record<PromotionValidityStatus, StatusBadgeTone> = {
  VIGENTE: 'success',
  FUTURA: 'info',
  VENCIDA: 'neutral',
};

export const PROMOTION_OPERATION_LABELS: Record<PromotionOperation, string> = {
  CREAR: 'Creación',
  ACTUALIZAR: 'Edición',
  ACTIVAR: 'Activación',
  DESACTIVAR: 'Desactivación',
};

export const PROMOTION_OPERATION_TONES: Record<PromotionOperation, StatusBadgeTone> = {
  CREAR: 'info',
  ACTUALIZAR: 'neutral',
  ACTIVAR: 'success',
  DESACTIVAR: 'warning',
};

export const RECALCULATION_STATUS_LABELS: Record<RecalculationStatus, string> = {
  PENDIENTE: 'Pendiente',
  EN_CURSO: 'En curso',
  OK: 'Completado',
  ERROR: 'Con error',
};

export const RECALCULATION_STATUS_TONES: Record<RecalculationStatus, StatusBadgeTone> = {
  PENDIENTE: 'warning',
  EN_CURSO: 'info',
  OK: 'success',
  ERROR: 'danger',
};

export function getCategoryLabel(category: string): string {
  return (PROMOTION_CATEGORY_LABELS as Record<string, string>)[category] ?? category;
}

export function getTypeLabel(type: PromotionType): string {
  return PROMOTION_TYPE_LABELS[type] ?? type;
}

export function formatPromotionParametersSummary(parameters: PromotionParameters): string {
  if (parameters.type === 'PORCENTAJE') {
    const base = formatPercentage(parameters.percentage);
    return parameters.capAmount ? `${base} (tope ${formatPenAmount(parameters.capAmount)})` : base;
  }
  if (parameters.type === 'MONTO_FIJO') {
    return `${formatPenAmount(parameters.amount)} (mín. ${formatPenAmount(parameters.minimumPurchase)})`;
  }
  if (parameters.type === 'DOS_POR_UNO') {
    return `2x1 · ${parameters.productCode}`;
  }
  return `Precio ${formatPenAmount(parameters.price)}`;
}
