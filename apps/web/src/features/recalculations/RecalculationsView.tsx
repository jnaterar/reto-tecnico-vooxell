'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActiveRecalculationResponse,
  PaginatedResult,
  RecalculationDto,
  RecalculationSortField,
  RecalculationStatus,
  SortDirection,
  StartRecalculationAcceptedResponse,
} from '@promotion-console/core/contracts';
import {
  Button,
  DataTable,
  InfoIcon,
  RefreshIcon,
  Select,
  StatusBadge,
  type DataTableColumn,
} from '@promotion-console/ui-kit';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PaginationControls } from '../../components/PaginationControls';
import { SearchInput } from '../../components/SearchInput';
import { SortableHeader } from '../../components/SortableHeader';
import { ApiClientError, apiRequest } from '../../lib/api-client';
import {
  RECALCULATION_STATUS_LABELS,
  RECALCULATION_STATUS_TONES,
  formatCleanDateTimeLima,
} from '../../lib/formatters';
import styles from './RecalculationsView.module.css';

const BASE_POLL_MS = 2000;
const MAX_POLL_BACKOFF_MS = 16000;
const MAX_CONSECUTIVE_POLL_ERRORS = 5;
const PROLONGED_PENDING_THRESHOLD_MS = 10000;

export interface RecalculationsViewProps {
  readonly initialActiveExecution: RecalculationDto | null;
  readonly initialHistory: PaginatedResult<RecalculationDto> | null;
  readonly initialError: string | null;
}

function isTerminalStatus(status: RecalculationDto['status']): boolean {
  return status === 'OK' || status === 'ERROR';
}

export function RecalculationsView({
  initialActiveExecution,
  initialHistory,
  initialError,
}: RecalculationsViewProps) {
  const [monitoredExecution, setMonitoredExecution] = useState<RecalculationDto | null>(
    initialActiveExecution,
  );
  const [history, setHistory] = useState<PaginatedResult<RecalculationDto> | null>(initialHistory);
  const [historyPage, setHistoryPage] = useState<number>(initialHistory?.page ?? 1);
  const [historyPageSize, setHistoryPageSize] = useState<number>(initialHistory?.pageSize ?? 10);
  const [statusFilter, setStatusFilter] = useState<RecalculationStatus | ''>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<RecalculationSortField | undefined>(undefined);
  const [sortDir, setSortDir] = useState<SortDirection | undefined>(undefined);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(initialError);

  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [actionBanner, setActionBanner] = useState<{
    readonly tone: 'warning' | 'danger' | 'info';
    readonly message: string;
    readonly conflictExecutionId?: number;
  } | null>(null);

  const [hasPollError, setHasPollError] = useState(false);
  const [consecutiveErrors, setConsecutiveErrors] = useState(0);
  const [disconnectedSinceMs, setDisconnectedSinceMs] = useState<number | null>(null);
  const [disconnectedSeconds, setDisconnectedSeconds] = useState(0);
  const [pollRetryTrigger, setPollRetryTrigger] = useState(0);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');
  const [isProlongedPending, setIsProlongedPending] = useState(false);

  const inFlightRef = useRef(false);
  const pollSeqRef = useRef(0);
  const consecutiveErrorsRef = useRef(0);
  const prevRetryTriggerRef = useRef(0);
  const lastAnnouncedMilestoneRef = useRef<string | null>(null);
  const historyPageRef = useRef(historyPage);
  const historyPageSizeRef = useRef(historyPageSize);
  const searchQueryRef = useRef(searchQuery);
  const sortByRef = useRef(sortBy);
  const sortDirRef = useRef(sortDir);
  useEffect(() => {
    historyPageRef.current = historyPage;
  }, [historyPage]);
  useEffect(() => {
    historyPageSizeRef.current = historyPageSize;
  }, [historyPageSize]);
  useEffect(() => {
    searchQueryRef.current = searchQuery;
  }, [searchQuery]);
  useEffect(() => {
    sortByRef.current = sortBy;
  }, [sortBy]);
  useEffect(() => {
    sortDirRef.current = sortDir;
  }, [sortDir]);

  const updateMilestoneAnnouncement = useCallback((exec: RecalculationDto) => {
    const milestoneKey =
      exec.status === 'EN_CURSO' && exec.progressPercent >= 50
        ? `${exec.id}-EN_CURSO-50`
        : `${exec.id}-${exec.status}`;

    if (lastAnnouncedMilestoneRef.current === milestoneKey) {
      return;
    }
    lastAnnouncedMilestoneRef.current = milestoneKey;

    if (exec.status === 'PENDIENTE') {
      setLiveAnnouncement(`Ejecución N° ${exec.id} en cola, esperando al worker.`);
    } else if (exec.status === 'EN_CURSO') {
      if (exec.progressPercent >= 50) {
        setLiveAnnouncement(
          `Ejecución N° ${exec.id} en curso: ${exec.progressPercent} % completado.`,
        );
      } else {
        setLiveAnnouncement(`Ejecución N° ${exec.id} iniciada por el worker.`);
      }
    } else if (exec.status === 'OK') {
      setLiveAnnouncement(
        `Ejecución N° ${exec.id} finalizada correctamente (${exec.processedProducts} productos procesados).`,
      );
    } else {
      setLiveAnnouncement(
        `Ejecución N° ${exec.id} finalizada con error: ${exec.message ?? 'Error en el proceso.'}`,
      );
    }
  }, []);

  const clearPollDisconnection = useCallback(() => {
    consecutiveErrorsRef.current = 0;
    setConsecutiveErrors(0);
    setHasPollError(false);
    setDisconnectedSinceMs(null);
    setDisconnectedSeconds(0);
  }, []);

  const syncExecutionInHistory = useCallback((execution: RecalculationDto) => {
    setHistory((prev) => {
      if (!prev || !prev.items.some((item) => item.id === execution.id)) {
        return prev;
      }
      return {
        ...prev,
        items: prev.items.map((item) => (item.id === execution.id ? execution : item)),
      };
    });
  }, []);

  const loadHistoryPage = useCallback(
    async (
      page: number,
      signal?: AbortSignal,
      overrides?: {
        readonly q?: string;
        readonly sortBy?: RecalculationSortField;
        readonly sortDir?: SortDirection;
        readonly pageSize?: number;
      },
    ) => {
      setIsHistoryLoading(true);
      setHistoryError(null);
      const qValue = overrides && 'q' in overrides ? overrides.q : searchQueryRef.current;
      const sortByValue = overrides && 'sortBy' in overrides ? overrides.sortBy : sortByRef.current;
      const sortDirValue =
        overrides && 'sortDir' in overrides ? overrides.sortDir : sortDirRef.current;
      const pageSizeValue =
        overrides && 'pageSize' in overrides ? overrides.pageSize : historyPageSizeRef.current;

      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSizeValue),
      });
      if (qValue) params.set('q', qValue);
      if (sortByValue) params.set('sortBy', sortByValue);
      if (sortDirValue) params.set('sortDir', sortDirValue);

      try {
        const data = await apiRequest<PaginatedResult<RecalculationDto>>(
          `/api/recalculations?${params.toString()}`,
          { signal },
        );
        setHistory(data);
        setHistoryPage(data.page);
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        const msg =
          error instanceof ApiClientError
            ? error.message
            : 'No se pudo cargar el histórico de ejecuciones.';
        setHistoryError(msg);
      } finally {
        setIsHistoryLoading(false);
      }
    },
    [],
  );

  const handleSearchChange = useCallback(
    (nextQ: string) => {
      setSearchQuery(nextQ);
      void loadHistoryPage(1, undefined, { q: nextQ });
    },
    [loadHistoryPage],
  );

  const handleStatusFilterChange = useCallback(
    (nextStatus: RecalculationStatus | '') => {
      setStatusFilter(nextStatus);
      setHistoryPage(1);
      void loadHistoryPage(1);
    },
    [loadHistoryPage],
  );

  const handlePageSizeChange = useCallback(
    (nextPageSize: number) => {
      setHistoryPageSize(nextPageSize);
      void loadHistoryPage(1, undefined, { pageSize: nextPageSize });
    },
    [loadHistoryPage],
  );

  const handleSort = useCallback(
    (field: RecalculationSortField | undefined, nextDir: SortDirection | undefined) => {
      setSortBy(field);
      setSortDir(nextDir);
      void loadHistoryPage(1, undefined, { sortBy: field, sortDir: nextDir });
    },
    [loadHistoryPage],
  );

  // Al montar o volver a la pantalla, consultar si existe una ejecución activa persistida en SQL.
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<ActiveRecalculationResponse>('/api/recalculations/active', {
      signal: controller.signal,
    })
      .then((res) => {
        if (res.active && res.execution) {
          setMonitoredExecution(res.execution);
          syncExecutionInHistory(res.execution);
          updateMilestoneAnnouncement(res.execution);
        }
      })
      .catch(() => {
        // Si falla la comprobación inicial silenciosa, el usuario conserva el estado SSR.
      });

    return () => {
      controller.abort();
    };
  }, [syncExecutionInHistory, updateMilestoneAnnouncement]);

  // Actualizar contador de desconexión en vivo cada 1000 ms mientras exista indisponibilidad.
  useEffect(() => {
    if (disconnectedSinceMs === null) {
      return;
    }

    const intervalId = setInterval(() => {
      setDisconnectedSeconds(Math.max(0, Math.floor((Date.now() - disconnectedSinceMs) / 1000)));
    }, 1000);

    return () => {
      clearInterval(intervalId);
    };
  }, [disconnectedSinceMs]);

  // Evaluar periódicamente si una ejecución PENDIENTE lleva demasiado tiempo sin ser reclamada.
  useEffect(() => {
    if (!monitoredExecution || monitoredExecution.status !== 'PENDIENTE') {
      return;
    }

    const createdMs = Date.parse(monitoredExecution.createdAt);
    const checkPendingAge = () => {
      if (Number.isFinite(createdMs)) {
        setIsProlongedPending(Date.now() - createdMs >= PROLONGED_PENDING_THRESHOLD_MS);
      }
    };

    const initialTimer = setTimeout(checkPendingAge, 0);
    const interval = setInterval(checkPendingAge, 2000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [monitoredExecution]);

  const showProlongedPendingNotice =
    monitoredExecution?.status === 'PENDIENTE' && isProlongedPending;

  const monitoredId = monitoredExecution?.id ?? null;
  const monitoredStatus = monitoredExecution?.status ?? null;

  // Único dueño del polling mientras la ejecución monitoreada esté en estado no terminal.
  useEffect(() => {
    if (monitoredId === null || monitoredStatus === null || isTerminalStatus(monitoredStatus)) {
      return;
    }

    let isDisposed = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const activeController = new AbortController();
    consecutiveErrorsRef.current = 0;

    const scheduleNext = (delayMs: number) => {
      if (isDisposed) {
        return;
      }
      timeoutId = setTimeout(() => {
        void runPoll();
      }, delayMs);
    };

    const runPoll = async () => {
      if (isDisposed || inFlightRef.current) {
        return;
      }

      inFlightRef.current = true;
      const seq = ++pollSeqRef.current;

      try {
        const latest = await apiRequest<RecalculationDto>(`/api/recalculations/${monitoredId}`, {
          signal: activeController.signal,
        });

        if (isDisposed || seq !== pollSeqRef.current) {
          return;
        }

        clearPollDisconnection();
        setMonitoredExecution(latest);
        syncExecutionInHistory(latest);
        updateMilestoneAnnouncement(latest);

        if (isTerminalStatus(latest.status)) {
          void loadHistoryPage(historyPageRef.current);
          return;
        }

        scheduleNext(BASE_POLL_MS);
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        if (isDisposed || seq !== pollSeqRef.current) {
          return;
        }

        consecutiveErrorsRef.current += 1;
        const attempts = consecutiveErrorsRef.current;
        setConsecutiveErrors(attempts);
        setHasPollError(true);

        const isUnavailableOrNetworkError =
          !(error instanceof ApiClientError) ||
          error.code === 'NETWORK_ERROR' ||
          error.status === 0 ||
          error.status === 503 ||
          error.status >= 500;

        if (isUnavailableOrNetworkError) {
          setDisconnectedSinceMs((prev) => (prev === null ? Date.now() : prev));
        }

        if (attempts >= MAX_CONSECUTIVE_POLL_ERRORS) {
          return;
        }

        const backoffDelay = Math.min(BASE_POLL_MS * 2 ** (attempts - 1), MAX_POLL_BACKOFF_MS);
        scheduleNext(backoffDelay);
      } finally {
        inFlightRef.current = false;
      }
    };

    if (pollRetryTrigger !== prevRetryTriggerRef.current) {
      prevRetryTriggerRef.current = pollRetryTrigger;
      void runPoll();
    } else {
      scheduleNext(BASE_POLL_MS);
    }

    return () => {
      isDisposed = true;
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      activeController.abort();
      inFlightRef.current = false;
    };
  }, [
    monitoredId,
    monitoredStatus,
    pollRetryTrigger,
    clearPollDisconnection,
    loadHistoryPage,
    syncExecutionInHistory,
    updateMilestoneAnnouncement,
  ]);

  const handleRetryMonitoring = () => {
    consecutiveErrorsRef.current = 0;
    setPollRetryTrigger((prev) => prev + 1);
  };

  const handleConfirmStart = async () => {
    setIsStarting(true);
    setActionBanner(null);

    try {
      const accepted = await apiRequest<StartRecalculationAcceptedResponse>('/api/recalculations', {
        method: 'POST',
        body: {},
      });
      clearPollDisconnection();
      setIsConfirmOpen(false);
      setMonitoredExecution(accepted.execution);
      updateMilestoneAnnouncement(accepted.execution);
      void loadHistoryPage(1);
    } catch (error: unknown) {
      setIsConfirmOpen(false);
      if (error instanceof ApiClientError && error.status === 409) {
        setActionBanner({
          tone: 'warning',
          message: error.message,
          conflictExecutionId: error.activeExecutionId,
        });
        if (error.activeExecutionId) {
          try {
            const activeExec = await apiRequest<RecalculationDto>(
              `/api/recalculations/${error.activeExecutionId}`,
            );
            setMonitoredExecution(activeExec);
            syncExecutionInHistory(activeExec);
            updateMilestoneAnnouncement(activeExec);
          } catch {
            // Si falla la lectura inmediata, el banner mantiene el enlace/botón para seguirla.
          }
        }
        return;
      }

      const msg =
        error instanceof ApiClientError
          ? error.message
          : 'No se pudo iniciar el proceso de recálculo.';
      setActionBanner({
        tone: 'danger',
        message: msg,
      });
    } finally {
      setIsStarting(false);
    }
  };

  const handleFollowExecution = async (executionId: number) => {
    setActionBanner(null);
    try {
      const exec = await apiRequest<RecalculationDto>(`/api/recalculations/${executionId}`);
      clearPollDisconnection();
      setMonitoredExecution(exec);
      syncExecutionInHistory(exec);
      updateMilestoneAnnouncement(exec);
      setPollRetryTrigger((prev) => prev + 1);
    } catch (error: unknown) {
      const msg =
        error instanceof ApiClientError
          ? error.message
          : `No se pudo consultar la ejecución N° ${executionId}.`;
      setActionBanner({ tone: 'danger', message: msg });
    }
  };

  const isCriticalDisconnection = disconnectedSeconds >= 30;
  const pollErrorMessage = isCriticalDisconnection
    ? `Servicio no disponible (503 / sin conexión por ${disconnectedSeconds} s — umbral de 30 s superado). Si el worker se detuvo, SQL Server marcará la ejecución como ERROR al restablecerse.`
    : consecutiveErrors >= MAX_CONSECUTIVE_POLL_ERRORS
      ? `Sin respuesta del servidor (hace ${disconnectedSeconds} s). Pulsa «Reconectar ahora» cuando el servicio vuelva.`
      : `Sin respuesta del servidor (hace ${disconnectedSeconds} s de 30 s de tolerancia de latido) • Reintento ${consecutiveErrors} de ${MAX_CONSECUTIVE_POLL_ERRORS}...`;

  const isActiveInFlight =
    monitoredExecution !== null && !isTerminalStatus(monitoredExecution.status);

  const historyRows = statusFilter
    ? (history?.items ?? []).filter((item) => item.status === statusFilter)
    : (history?.items ?? []);

  const historyEmptyMessage =
    statusFilter || searchQuery
      ? 'No se encontraron ejecuciones que coincidan con los filtros seleccionados.'
      : 'Aún no se registran ejecuciones de recálculo.';

  const columns: readonly DataTableColumn<RecalculationDto>[] = [
    {
      id: 'id',
      header: (
        <span className={styles.columnHeaderWithInfo}>
          <SortableHeader
            label="ID"
            field="id"
            activeSortBy={sortBy}
            activeSortDir={sortDir}
            disabled={isHistoryLoading}
            onSort={handleSort}
          />
          <span className={styles.infoWrapper}>
            <button
              type="button"
              className={styles.headerInfoButton}
              aria-label="Por qué los IDs pueden saltar de mil en mil"
              aria-describedby="recalculations-id-identity-tooltip"
            >
              <InfoIcon size={14} />
            </button>
            <span
              id="recalculations-id-identity-tooltip"
              role="tooltip"
              className={styles.headerInfoTooltipLeft}
            >
              Identificador único generado por SQL Server (IDENTITY). Por rendimiento, el motor
              reserva bloques de 1,000 números en memoria; si el contenedor se detiene abruptamente,
              descarta los no usados y continúa en el siguiente bloque.
            </span>
          </span>
        </span>
      ),
      render: (row) => <strong>{row.id}</strong>,
    },
    {
      id: 'status',
      header: (
        <SortableHeader
          label="Estado"
          field="status"
          activeSortBy={sortBy}
          activeSortDir={sortDir}
          disabled={isHistoryLoading}
          onSort={handleSort}
        />
      ),
      render: (row) => (
        <StatusBadge tone={RECALCULATION_STATUS_TONES[row.status]}>
          {RECALCULATION_STATUS_LABELS[row.status]}
        </StatusBadge>
      ),
    },
    {
      id: 'progress',
      header: (
        <SortableHeader
          label="Progreso"
          field="progressPct"
          activeSortBy={sortBy}
          activeSortDir={sortDir}
          disabled={isHistoryLoading}
          onSort={handleSort}
        />
      ),
      render: (row) => (
        <span>
          {row.progressPercent} % ({row.processedProducts}/{row.totalProducts})
        </span>
      ),
    },
    {
      id: 'initiatedBy',
      header: 'Iniciado por',
      render: (row) => <span>{row.initiatedBy}</span>,
    },
    {
      id: 'dates',
      header: (
        <SortableHeader
          label="Inicio / Fin"
          field="startedAt"
          activeSortBy={sortBy}
          activeSortDir={sortDir}
          disabled={isHistoryLoading}
          onSort={handleSort}
        />
      ),
      render: (row) => (
        <div className={styles.dateCell}>
          <span>{formatCleanDateTimeLima(row.startedAt ?? row.createdAt)}</span>
          <span className={styles.mutedText}>{formatCleanDateTimeLima(row.finishedAt)}</span>
        </div>
      ),
    },
    {
      id: 'message',
      header: 'Mensaje',
      render: (row) => <span className={styles.messageCell}>{row.message ?? '—'}</span>,
    },
  ];

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>Recálculo de precios</h1>
            <div className={styles.infoWrapper}>
              <button
                type="button"
                className={styles.infoButton}
                aria-label="Arquitectura del proceso de recálculo"
                aria-describedby="recalculations-architecture-tooltip"
              >
                <InfoIcon size={15} />
              </button>
              <div
                id="recalculations-architecture-tooltip"
                role="tooltip"
                className={styles.infoTooltip}
              >
                Al confirmar, el servidor registra la solicitud al instante y un proceso en segundo
                plano simula el recálculo durante ~60 segundos. Solo puede ejecutarse un recálculo a
                la vez en toda la consola.
              </div>
            </div>
          </div>
          <p className={styles.subtitle}>
            Lanza y monitorea la ejecución asíncrona simulada (~60 segundos, exclusión global).
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          className={styles.headerActionButton}
          disabled={isActiveInFlight || isStarting}
          loading={isStarting}
          onClick={() => setIsConfirmOpen(true)}
        >
          <RefreshIcon />
          <span>{isActiveInFlight ? 'Recálculo en curso' : 'Iniciar recálculo'}</span>
        </Button>
      </div>

      <div className={styles.srOnly} aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {actionBanner ? (
        <div
          role="alert"
          className={actionBanner.tone === 'warning' ? styles.warningBanner : styles.errorBanner}
        >
          <span>{actionBanner.message}</span>
          {actionBanner.conflictExecutionId ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleFollowExecution(actionBanner.conflictExecutionId!)}
            >
              Seguir ejecución N° {actionBanner.conflictExecutionId}
            </Button>
          ) : null}
        </div>
      ) : null}

      <section className={styles.monitorCard} aria-labelledby="monitor-heading">
        <div className={styles.monitorHeader}>
          <div className={styles.titleRow}>
            <h2 id="monitor-heading" className={styles.sectionTitle}>
              Monitor de ejecución
            </h2>
            <div className={styles.infoWrapper}>
              <button
                type="button"
                className={styles.infoButton}
                aria-label="Mecanismo de seguimiento y recuperación"
                aria-describedby="recalculations-monitor-tooltip"
              >
                <InfoIcon size={14} />
              </button>
              <div
                id="recalculations-monitor-tooltip"
                role="tooltip"
                className={styles.infoTooltip}
              >
                Al iniciar, el proceso sortea una única vez una probabilidad de fallo del 20 % y
                guarda esa decisión. Envía una señal de actividad (heartbeat) cada 2 segundos; si
                falla o deja de responder por más de 30 segundos, pasa a ERROR conservando el avance
                logrado.
              </div>
            </div>
          </div>
          {monitoredExecution ? (
            <StatusBadge tone={RECALCULATION_STATUS_TONES[monitoredExecution.status]}>
              {`${RECALCULATION_STATUS_LABELS[monitoredExecution.status]} (N° ${monitoredExecution.id})`}
            </StatusBadge>
          ) : (
            <div className={styles.titleRow}>
              <StatusBadge tone="neutral">Sin ejecución activa</StatusBadge>
              <div className={styles.infoWrapper}>
                <button
                  type="button"
                  className={styles.infoButton}
                  aria-label="Por qué no hay ejecución activa"
                  aria-describedby="recalculations-idle-tooltip"
                >
                  <InfoIcon size={14} />
                </button>
                <div
                  id="recalculations-idle-tooltip"
                  role="tooltip"
                  className={`${styles.infoTooltip} ${styles.infoTooltipRight}`}
                >
                  El monitor solo rastrea procesos en cola o en ejecución. Las ejecuciones
                  completadas o con error se muestran en el histórico inferior.
                </div>
              </div>
            </div>
          )}
        </div>

        {!monitoredExecution ? (
          <p className={styles.emptyMonitorText}>
            No hay ninguna ejecución activa en este momento. Puedes iniciar un nuevo recálculo
            cuando lo necesites.
          </p>
        ) : (
          <div className={styles.monitorBody}>
            <div className={styles.progressHeader}>
              <span className={styles.progressLabel}>
                Avance reportado por SQL Server:{' '}
                <strong>{monitoredExecution.progressPercent} %</strong>
              </span>
              <span className={styles.counterLabel}>
                {monitoredExecution.processedProducts} de {monitoredExecution.totalProducts}{' '}
                productos
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Progreso del recálculo de precios"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={monitoredExecution.progressPercent}
              className={styles.progressTrack}
            >
              <div
                className={
                  monitoredExecution.status === 'ERROR'
                    ? styles.progressFillError
                    : monitoredExecution.status === 'OK'
                      ? styles.progressFillSuccess
                      : styles.progressFillActive
                }
                style={{ width: `${monitoredExecution.progressPercent}%` }}
              />
            </div>

            {showProlongedPendingNotice ? (
              <div role="status" className={styles.warningBanner}>
                La ejecución N° {monitoredExecution.id} permanece en estado PENDIENTE. El worker aún
                no la ha reclamado; el avance permanecerá en 0 % hasta que el proceso en segundo
                plano la tome.
              </div>
            ) : null}

            {hasPollError ? (
              <div
                role="alert"
                className={
                  isCriticalDisconnection ? styles.pollErrorBannerCritical : styles.pollErrorBanner
                }
              >
                <span>{pollErrorMessage}</span>
                <Button type="button" variant="secondary" onClick={handleRetryMonitoring}>
                  Reconectar ahora
                </Button>
              </div>
            ) : null}

            <dl className={styles.metaGrid}>
              <div>
                <dt>Iniciado por</dt>
                <dd>{monitoredExecution.initiatedBy}</dd>
              </div>
              <div>
                <dt>Creación en cola</dt>
                <dd>{formatCleanDateTimeLima(monitoredExecution.createdAt)}</dd>
              </div>
              <div>
                <dt>Inicio efectivo</dt>
                <dd>{formatCleanDateTimeLima(monitoredExecution.startedAt)}</dd>
              </div>
              <div>
                <dt>Finalización</dt>
                <dd>{formatCleanDateTimeLima(monitoredExecution.finishedAt)}</dd>
              </div>
              <div>
                <dt>Última señal (heartbeat)</dt>
                <dd>{formatCleanDateTimeLima(monitoredExecution.heartbeatAt)}</dd>
              </div>
              <div>
                <dt>Mensaje del proceso</dt>
                <dd>{monitoredExecution.message ?? 'En espera de actualización...'}</dd>
              </div>
            </dl>
          </div>
        )}
      </section>

      <section className={styles.historyCard} aria-labelledby="recalc-history-heading">
        <div className={styles.monitorHeader}>
          <h2 id="recalc-history-heading" className={styles.sectionTitle}>
            Histórico de ejecuciones
          </h2>
          <Button
            type="button"
            variant="secondary"
            className={styles.historyRefreshButton}
            disabled={isHistoryLoading}
            onClick={() => void loadHistoryPage(historyPage)}
          >
            <RefreshIcon />
            <span>Actualizar histórico</span>
          </Button>
        </div>

        <div
          className={styles.historyFiltersSection}
          aria-label="Filtros del histórico de ejecuciones"
        >
          <div className={styles.historyFiltersRow}>
            <div className={styles.filterField}>
              <label htmlFor="recalculations-search" className={styles.filterLabel}>
                Buscar
              </label>
              <SearchInput
                id="recalculations-search"
                value={searchQuery}
                placeholder="Buscar por ID, usuario o mensaje..."
                ariaLabel="Buscar ejecuciones por ID, usuario o mensaje"
                disabled={isHistoryLoading}
                onSearchChange={handleSearchChange}
              />
            </div>

            <div className={styles.filterField}>
              <label htmlFor="recalculations-status" className={styles.filterLabel}>
                Estado
              </label>
              <Select
                id="recalculations-status"
                value={statusFilter}
                disabled={isHistoryLoading}
                onChange={(event) =>
                  handleStatusFilterChange((event.target.value || '') as RecalculationStatus | '')
                }
              >
                <option value="">Todos</option>
                <option value="EN_CURSO">En curso</option>
                <option value="OK">Completado</option>
                <option value="ERROR">Con error</option>
                <option value="PENDIENTE">Pendiente</option>
              </Select>
            </div>
          </div>
        </div>

        {historyError ? (
          <div role="alert" className={styles.errorBanner}>
            <span>{historyError}</span>
            <Button
              type="button"
              variant="secondary"
              disabled={isHistoryLoading}
              onClick={() => void loadHistoryPage(historyPage)}
            >
              Reintentar
            </Button>
          </div>
        ) : null}

        <div className={styles.desktopTableWrapper}>
          <DataTable<RecalculationDto>
            caption="Ejecuciones anteriores de recálculo de precios"
            visuallyHideCaption
            embedded
            columns={columns}
            rows={historyRows}
            rowKey={(row) => String(row.id)}
            loading={isHistoryLoading}
            loadingMessage="Cargando histórico de ejecuciones..."
            emptyMessage={historyEmptyMessage}
          />
        </div>

        <div className={styles.mobileCardsList}>
          {isHistoryLoading ? (
            <p className={styles.mobileStateText} aria-busy="true">
              Cargando histórico de ejecuciones...
            </p>
          ) : historyRows.length === 0 ? (
            <p className={styles.mobileStateText}>{historyEmptyMessage}</p>
          ) : (
            <ul className={styles.mobileCardsUl}>
              {historyRows.map((row) => (
                <li key={row.id} className={styles.mobileCard}>
                  <div className={styles.mobileCardTop}>
                    <strong className={styles.mobileCardId}>ID #{row.id}</strong>
                    <StatusBadge tone={RECALCULATION_STATUS_TONES[row.status]}>
                      {RECALCULATION_STATUS_LABELS[row.status]}
                    </StatusBadge>
                  </div>

                  <div className={styles.mobileCardBody}>
                    <div className={styles.mobileProgressRow}>
                      <span className={styles.mobileMetaLabel}>Progreso</span>
                      <strong className={styles.mobileProgressValue}>
                        {row.progressPercent} % ({row.processedProducts}/{row.totalProducts})
                      </strong>
                    </div>
                    <div className={styles.mobileProgressTrack}>
                      <div
                        className={
                          row.status === 'ERROR'
                            ? styles.progressFillError
                            : row.status === 'OK'
                              ? styles.progressFillSuccess
                              : styles.progressFillActive
                        }
                        style={{ width: `${row.progressPercent}%` }}
                      />
                    </div>
                    <p className={styles.mobileCardMessage}>{row.message ?? '—'}</p>
                  </div>

                  <div className={styles.mobileCardFooter}>
                    <span className={styles.mobileMetaValue}>
                      Iniciado por: <strong>{row.initiatedBy}</strong>
                    </span>
                    <span className={styles.mobileCardDates}>
                      {formatCleanDateTimeLima(row.startedAt ?? row.createdAt)} →{' '}
                      {formatCleanDateTimeLima(row.finishedAt)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {history && history.total > 0 ? (
          <div className={styles.paginationFooter}>
            <PaginationControls
              page={history.page}
              totalPages={history.totalPages}
              total={history.total}
              itemLabel="ejecuciones"
              isLoading={isHistoryLoading}
              pageSize={historyPageSize}
              onPageSizeChange={handlePageSizeChange}
              onPageChange={(nextPage) => void loadHistoryPage(nextPage)}
            />
          </div>
        ) : null}
      </section>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Confirmar inicio de recálculo"
        description="Se encolará una ejecución global de recálculo de precios (~60 segundos). Mientras permanezca pendiente o en curso no podrá iniciarse otra ejecución simultánea."
        confirmLabel="Confirmar e iniciar"
        cancelLabel="Cancelar"
        isConfirming={isStarting}
        onConfirm={() => void handleConfirmStart()}
        onCancel={() => setIsConfirmOpen(false)}
      />
    </div>
  );
}
