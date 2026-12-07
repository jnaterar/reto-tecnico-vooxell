'use client';

import { useEffect, useState } from 'react';
import type {
  PaginatedResult,
  PromotionHistoryEntryDto,
  PromotionHistorySortField,
  PromotionType,
  SortDirection,
} from '@promotion-console/core/contracts';
import {
  Button,
  ChevronDownIcon,
  InfoIcon,
  RefreshIcon,
  StatusBadge,
} from '@promotion-console/ui-kit';
import { PaginationControls } from '../../components/PaginationControls';
import { SearchInput } from '../../components/SearchInput';
import { SortableHeader } from '../../components/SortableHeader';
import { ApiClientError, apiRequest } from '../../lib/api-client';
import {
  PROMOTION_OPERATION_LABELS,
  PROMOTION_OPERATION_TONES,
  formatCleanDateTimeLima,
  formatCompactBusinessDate,
  formatPenAmount,
  formatPercentage,
  getCategoryLabel,
  getTypeLabel,
} from '../../lib/formatters';
import styles from './PromotionHistorySection.module.css';

interface FieldDiff {
  readonly label: string;
  readonly before: string | null;
  readonly after: string;
}

function formatJsonParameters(raw: unknown): string {
  if (!raw || typeof raw !== 'object') {
    return '—';
  }
  const obj = raw as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof obj.percentage === 'string') {
    parts.push(`Porcentaje: ${formatPercentage(obj.percentage)}`);
  }
  if (typeof obj.capAmount === 'string') {
    parts.push(`Tope: ${formatPenAmount(obj.capAmount)}`);
  }
  if (typeof obj.amount === 'string') {
    parts.push(`Monto: ${formatPenAmount(obj.amount)}`);
  }
  if (typeof obj.minimumPurchase === 'string') {
    parts.push(`Compra mínima: ${formatPenAmount(obj.minimumPurchase)}`);
  }
  if (typeof obj.productCode === 'string') {
    parts.push(`Producto 2x1: ${obj.productCode}`);
  }
  if (typeof obj.price === 'string') {
    parts.push(`Precio especial: ${formatPenAmount(obj.price)}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Sin parámetros';
}

function formatSnapshotField(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return 'Sin especificar';
  }
  if (key === 'categoria' && typeof value === 'string') {
    return getCategoryLabel(value);
  }
  if (key === 'tipo' && typeof value === 'string') {
    return getTypeLabel(value as PromotionType);
  }
  if ((key === 'vigente_desde' || key === 'vigente_hasta') && typeof value === 'string') {
    return formatCompactBusinessDate(value.slice(0, 10));
  }
  if (key === 'activo') {
    return value === true || value === 1 ? 'Activa' : 'Inactiva';
  }
  if (key === 'parametros') {
    return formatJsonParameters(value);
  }
  return String(value);
}

const TRACKED_HISTORY_FIELDS: ReadonlyArray<{ readonly key: string; readonly label: string }> = [
  { key: 'codigo', label: 'Código' },
  { key: 'nombre', label: 'Nombre' },
  { key: 'categoria', label: 'Categoría' },
  { key: 'producto_codigo', label: 'Producto objetivo' },
  { key: 'tipo', label: 'Tipo de mecánica' },
  { key: 'parametros', label: 'Parámetros' },
  { key: 'vigente_desde', label: 'Vigente desde' },
  { key: 'vigente_hasta', label: 'Vigente hasta' },
  { key: 'activo', label: 'Estado' },
];

function computeEntryDiffs(entry: PromotionHistoryEntryDto): readonly FieldDiff[] {
  const prev = entry.previousValues;
  const next = entry.newValues;

  if (!prev) {
    return TRACKED_HISTORY_FIELDS.map(({ key, label }) => ({
      label,
      before: null,
      after: formatSnapshotField(key, next[key]),
    }));
  }

  const diffs: FieldDiff[] = [];
  for (const { key, label } of TRACKED_HISTORY_FIELDS) {
    const beforeFormatted = formatSnapshotField(key, prev[key]);
    const afterFormatted = formatSnapshotField(key, next[key]);
    if (beforeFormatted !== afterFormatted) {
      diffs.push({
        label,
        before: beforeFormatted,
        after: afterFormatted,
      });
    }
  }

  return diffs;
}

function buildEntrySummary(entry: PromotionHistoryEntryDto, diffs: readonly FieldDiff[]): string {
  if (entry.operation === 'CREAR' || !entry.previousValues) {
    return 'Registro inicial de la promoción';
  }
  if (diffs.length === 0) {
    return 'Actualización sin cambios en campos comerciales';
  }
  return diffs.map((diff) => diff.label).join(', ');
}

export interface PromotionHistorySectionProps {
  readonly promotionId: number;
  readonly initialHistory: PaginatedResult<PromotionHistoryEntryDto> | null;
  readonly initialError: string | null;
}

const HISTORY_PAGE_SIZE = 10;

export function PromotionHistorySection({
  promotionId,
  initialHistory,
  initialError,
}: PromotionHistorySectionProps) {
  const [history, setHistory] = useState<PaginatedResult<PromotionHistoryEntryDto> | null>(
    initialHistory,
  );
  const [isLoading, setIsLoading] = useState(initialHistory === null && initialError === null);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<PromotionHistorySortField | undefined>(undefined);
  const [sortDir, setSortDir] = useState<SortDirection | undefined>(undefined);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<number>>(() => new Set());

  const toggleEntry = (entryId: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) {
        next.delete(entryId);
      } else {
        next.add(entryId);
      }
      return next;
    });
  };

  const loadPage = async (
    page: number,
    overrides?: {
      readonly q?: string;
      readonly sortBy?: PromotionHistorySortField;
      readonly sortDir?: SortDirection;
    },
  ) => {
    setIsLoading(true);
    setErrorMessage(null);
    const qValue = overrides && 'q' in overrides ? overrides.q : searchQuery;
    const sortByValue = overrides && 'sortBy' in overrides ? overrides.sortBy : sortBy;
    const sortDirValue = overrides && 'sortDir' in overrides ? overrides.sortDir : sortDir;

    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(HISTORY_PAGE_SIZE),
    });
    if (qValue) params.set('q', qValue);
    if (sortByValue) params.set('sortBy', sortByValue);
    if (sortDirValue) params.set('sortDir', sortDirValue);

    try {
      const data = await apiRequest<PaginatedResult<PromotionHistoryEntryDto>>(
        `/api/promotions/${promotionId}/history?${params.toString()}`,
      );
      setHistory(data);
    } catch (error: unknown) {
      const msg =
        error instanceof ApiClientError
          ? error.message
          : 'No se pudo cargar el historial de la promoción.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSearchChange = (nextQ: string) => {
    setSearchQuery(nextQ);
    void loadPage(1, { q: nextQ });
  };

  const handleSort = (
    field: PromotionHistorySortField | undefined,
    nextDir: SortDirection | undefined,
  ) => {
    setSortBy(field);
    setSortDir(nextDir);
    void loadPage(1, { sortBy: field, sortDir: nextDir });
  };

  useEffect(() => {
    if (initialHistory !== null || initialError !== null) {
      return;
    }
    const controller = new AbortController();
    apiRequest<PaginatedResult<PromotionHistoryEntryDto>>(
      `/api/promotions/${promotionId}/history?page=1&pageSize=${HISTORY_PAGE_SIZE}`,
      { signal: controller.signal },
    )
      .then((data) => {
        setHistory(data);
        setErrorMessage(null);
        setIsLoading(false);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        const msg =
          error instanceof ApiClientError
            ? error.message
            : 'No se pudo cargar el historial de la promoción.';
        setErrorMessage(msg);
        setIsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [initialError, initialHistory, promotionId]);

  return (
    <section className={styles.section} aria-labelledby="history-heading">
      <div className={styles.header}>
        <div>
          <div className={styles.headingRow}>
            <h2 id="history-heading" className={styles.heading}>
              Historial de auditoría
            </h2>
            <div className={styles.infoWrapper}>
              <button
                type="button"
                className={styles.infoButton}
                aria-label="Garantía transaccional de auditoría"
                aria-describedby="promotion-history-audit-tooltip"
              >
                <InfoIcon size={14} />
              </button>
              <div
                id="promotion-history-audit-tooltip"
                role="tooltip"
                className={styles.infoTooltip}
              >
                Cada creación, edición o cambio de estado guarda su historial en la misma operación
                de base de datos. Si falla el registro de auditoría, el cambio se deshace
                automáticamente para mantener la integridad.
              </div>
            </div>
          </div>
          <p className={styles.subheading}>
            Registro transaccional de creación, ediciones y cambios de estado.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={isLoading}
          onClick={() => loadPage(history?.page ?? 1)}
        >
          <RefreshIcon />
          <span>Actualizar historial</span>
        </Button>
      </div>

      <div className={styles.controlsBar}>
        <div className={styles.searchBox}>
          <SearchInput
            id={`history-search-${promotionId}`}
            value={searchQuery}
            placeholder="Buscar por acción, usuario o detalle..."
            ariaLabel="Buscar en el historial por acción, usuario o detalle"
            disabled={isLoading}
            onSearchChange={handleSearchChange}
          />
        </div>
        <div className={styles.sortBar} role="group" aria-label="Ordenar historial">
          <span className={styles.sortLabel}>Ordenar por:</span>
          <SortableHeader
            label="Fecha"
            field="createdAt"
            activeSortBy={sortBy}
            activeSortDir={sortDir}
            disabled={isLoading}
            onSort={handleSort}
          />
          <SortableHeader
            label="Acción"
            field="actionType"
            activeSortBy={sortBy}
            activeSortDir={sortDir}
            disabled={isLoading}
            onSort={handleSort}
          />
        </div>
      </div>

      {errorMessage ? (
        <div role="alert" className={styles.errorBanner}>
          <span>{errorMessage}</span>
          <Button
            type="button"
            variant="secondary"
            disabled={isLoading}
            onClick={() => loadPage(history?.page ?? 1)}
          >
            <RefreshIcon />
            <span>Reintentar</span>
          </Button>
        </div>
      ) : null}

      {isLoading ? (
        <p className={styles.statusText} aria-busy="true">
          Cargando historial de auditoría...
        </p>
      ) : null}

      {!isLoading && !errorMessage && (!history || history.items.length === 0) ? (
        <p className={styles.statusText}>No hay movimientos registrados para esta promoción.</p>
      ) : null}

      {history && history.items.length > 0 ? (
        <>
          <ol className={styles.timeline}>
            {history.items.map((entry) => {
              const diffs = computeEntryDiffs(entry);
              const isExpanded = expandedIds.has(entry.id);
              const summary = buildEntrySummary(entry, diffs);
              const panelId = `history-entry-panel-${entry.id}`;

              return (
                <li key={entry.id} className={styles.entryCard}>
                  <button
                    type="button"
                    className={styles.entryTrigger}
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                    onClick={() => toggleEntry(entry.id)}
                  >
                    <span className={styles.entryMain}>
                      <StatusBadge tone={PROMOTION_OPERATION_TONES[entry.operation]}>
                        {PROMOTION_OPERATION_LABELS[entry.operation]}
                      </StatusBadge>
                      <span className={styles.actorText}>
                        por <strong>{entry.user}</strong>
                      </span>
                      <span className={styles.summaryText}>{summary}</span>
                    </span>

                    <span className={styles.entryAside}>
                      <time dateTime={entry.occurredAt} className={styles.dateText}>
                        {formatCleanDateTimeLima(entry.occurredAt)}
                      </time>
                      <span
                        className={
                          isExpanded
                            ? `${styles.chevron} ${styles.chevronExpanded}`
                            : styles.chevron
                        }
                        aria-hidden="true"
                      >
                        <ChevronDownIcon size={16} />
                      </span>
                    </span>
                  </button>

                  {isExpanded ? (
                    <div id={panelId} className={styles.entryBody}>
                      {diffs.length === 0 ? (
                        <p className={styles.noDiffText}>
                          Actualización registrada sin cambios en los campos comerciales.
                        </p>
                      ) : (
                        <dl className={styles.diffList}>
                          {diffs.map((diff) => (
                            <div key={diff.label} className={styles.diffRow}>
                              <dt className={styles.diffLabel}>{diff.label}</dt>
                              <dd className={styles.diffValue}>
                                {diff.before !== null ? (
                                  <>
                                    <span className={styles.beforeValue}>{diff.before}</span>
                                    <span className={styles.arrow} aria-hidden="true">
                                      →
                                    </span>
                                  </>
                                ) : null}
                                <span className={styles.afterValue}>{diff.after}</span>
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>

          <PaginationControls
            page={history.page}
            totalPages={history.totalPages}
            total={history.total}
            itemLabel="eventos"
            isLoading={isLoading}
            onPageChange={loadPage}
          />
        </>
      ) : null}
    </section>
  );
}
