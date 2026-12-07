'use client';

import { useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  PROMOTION_CATEGORIES,
  PROMOTION_TYPES,
  PROMOTION_VALIDITY_STATUSES,
  type ListPromotionsQuery,
  type PaginatedResult,
  type PromotionDto,
  type PromotionSortField,
  type SortDirection,
} from '@promotion-console/core/contracts';
import {
  Button,
  DataTable,
  EditIcon,
  InfoIcon,
  PlusIcon,
  RefreshIcon,
  Select,
  StatusBadge,
  type DataTableColumn,
} from '@promotion-console/ui-kit';
import { PaginationControls } from '../../components/PaginationControls';
import { SearchInput } from '../../components/SearchInput';
import { SortableHeader } from '../../components/SortableHeader';
import { Tooltip } from '../../components/Tooltip';
import {
  PROMOTION_CATEGORY_LABELS,
  PROMOTION_TYPE_LABELS,
  PROMOTION_VALIDITY_LABELS,
  PROMOTION_VALIDITY_TONES,
  formatCompactBusinessDate,
  formatCompactDateTimeLima,
  formatPromotionParametersSummary,
  getCategoryLabel,
  getTypeLabel,
} from '../../lib/formatters';
import styles from './PromotionsListView.module.css';

export interface PromotionsListViewProps {
  readonly query: ListPromotionsQuery;
  readonly result: PaginatedResult<PromotionDto> | null;
  readonly errorMessage: string | null;
}

function buildPromotionsUrl(next: Partial<ListPromotionsQuery>): string {
  const params = new URLSearchParams();
  if (next.q) params.set('q', next.q);
  if (next.category) params.set('category', next.category);
  if (next.type) params.set('type', next.type);
  if (next.status) params.set('status', next.status);
  if (next.validity) params.set('validity', next.validity);
  if (next.sortBy) params.set('sortBy', next.sortBy);
  if (next.sortDir) params.set('sortDir', next.sortDir);
  if (next.page && next.page > 1) params.set('page', String(next.page));
  if (next.pageSize && next.pageSize !== 20) params.set('pageSize', String(next.pageSize));
  const qs = params.toString();
  return qs ? `/promotions?${qs}` : '/promotions';
}

export function PromotionsListView({ query, result, errorMessage }: PromotionsListViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const hasActiveFilters = Boolean(
    query.q || query.category || query.type || query.status || query.validity || query.sortBy,
  );

  const navigateWithQuery = (nextQuery: ListPromotionsQuery) => {
    const url = buildPromotionsUrl(nextQuery);
    startTransition(() => {
      router.push(url);
    });
  };

  const handleFilterChange = (patch: Partial<ListPromotionsQuery>) => {
    navigateWithQuery({
      ...query,
      ...patch,
      page: 1,
    });
  };

  const handleClearFilters = () => {
    navigateWithQuery({
      page: 1,
      pageSize: query.pageSize,
    });
  };

  const handleSort = (
    field: PromotionSortField | undefined,
    nextDir: SortDirection | undefined,
  ) => {
    handleFilterChange({
      sortBy: field,
      sortDir: nextDir,
    });
  };

  const columns: readonly DataTableColumn<PromotionDto>[] = [
    {
      id: 'code',
      header: (
        <SortableHeader
          label="Código"
          field="code"
          activeSortBy={query.sortBy}
          activeSortDir={query.sortDir}
          disabled={isPending}
          onSort={handleSort}
        />
      ),
      render: (row) => (
        <div className={styles.codeCell}>
          <Link href={`/promotions/${row.id}`} className={styles.codeLink}>
            {row.code}
          </Link>
          <span className={styles.nameSubtext}>{row.name}</span>
        </div>
      ),
    },
    {
      id: 'target',
      header: (
        <SortableHeader
          label="Categoría / Producto"
          field="categoryName"
          activeSortBy={query.sortBy}
          activeSortDir={query.sortDir}
          disabled={isPending}
          onSort={handleSort}
        />
      ),
      render: (row) => (
        <div className={styles.targetCell}>
          <span className={styles.primaryCellText}>{getCategoryLabel(row.category)}</span>
          {row.productCode ? (
            <span className={styles.productSubtext}>Producto: {row.productCode}</span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'type',
      header: (
        <div className={styles.columnHeaderWithInfo}>
          <span>Mecánica</span>
          <div className={styles.infoWrapper}>
            <button
              type="button"
              className={styles.headerInfoButton}
              aria-label="Información sobre la columna Mecánica"
              aria-describedby="promotions-column-type-info-tooltip"
            >
              <InfoIcon size={14} />
            </button>
            <div
              id="promotions-column-type-info-tooltip"
              role="tooltip"
              className={styles.headerInfoTooltip}
            >
              Tipo de beneficio aplicado (porcentaje, monto fijo, 2x1 o precio especial) junto con
              sus condiciones.
            </div>
          </div>
        </div>
      ),
      render: (row) => (
        <div className={styles.targetCell}>
          <span className={styles.primaryCellText}>
            {formatPromotionParametersSummary(row.parameters)}
          </span>
          <span className={styles.productSubtext}>{getTypeLabel(row.type)}</span>
        </div>
      ),
    },
    {
      id: 'validity',
      header: (
        <SortableHeader
          label="Vigencia"
          field="validFrom"
          activeSortBy={query.sortBy}
          activeSortDir={query.sortDir}
          disabled={isPending}
          onSort={handleSort}
        />
      ),
      render: (row) => (
        <div className={styles.validityCell}>
          <div className={styles.validityTooltipWrapper}>
            <button
              type="button"
              className={styles.validityTrigger}
              aria-describedby={`promotion-validity-tooltip-${row.id}`}
            >
              <StatusBadge tone={PROMOTION_VALIDITY_TONES[row.validityStatus]} monochromeLabel>
                {PROMOTION_VALIDITY_LABELS[row.validityStatus]}
              </StatusBadge>
            </button>
            <div
              id={`promotion-validity-tooltip-${row.id}`}
              role="tooltip"
              className={styles.validityTooltip}
            >
              {formatCompactBusinessDate(row.validFrom)} – {formatCompactBusinessDate(row.validTo)}
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'active',
      header: (
        <div className={styles.columnHeaderWithInfo}>
          <SortableHeader
            label="Estado"
            field="active"
            activeSortBy={query.sortBy}
            activeSortDir={query.sortDir}
            disabled={isPending}
            onSort={handleSort}
          />
          <div className={styles.infoWrapper}>
            <button
              type="button"
              className={styles.headerInfoButton}
              aria-label="Información sobre la columna Estado"
              aria-describedby="promotions-column-status-info-tooltip"
            >
              <InfoIcon size={14} />
            </button>
            <div
              id="promotions-column-status-info-tooltip"
              role="tooltip"
              className={styles.headerInfoTooltip}
            >
              Indica si la promoción está encendida o apagada manualmente. Es independiente de las
              fechas de vigencia.
            </div>
          </div>
        </div>
      ),
      render: (row) => (
        <div className={styles.statusCell}>
          <StatusBadge tone={row.isActive ? 'success' : 'neutral'}>
            {row.isActive ? 'Activa' : 'Inactiva'}
          </StatusBadge>
        </div>
      ),
    },
    {
      id: 'updatedAt',
      header: (
        <div className={styles.columnHeaderWithInfo}>
          <SortableHeader
            label="Actualización"
            field="updatedAt"
            activeSortBy={query.sortBy}
            activeSortDir={query.sortDir}
            disabled={isPending}
            onSort={handleSort}
          />
          <div className={styles.infoWrapper}>
            <button
              type="button"
              className={styles.headerInfoButton}
              aria-label="Información sobre la columna Actualización"
              aria-describedby="promotions-column-updated-info-tooltip"
            >
              <InfoIcon size={14} />
            </button>
            <div
              id="promotions-column-updated-info-tooltip"
              role="tooltip"
              className={styles.headerInfoTooltip}
            >
              Fecha, hora y usuario que realizó el último cambio auditado sobre la regla.
            </div>
          </div>
        </div>
      ),
      render: (row) => (
        <div className={styles.updatedCell}>
          <span className={styles.updatedAtText}>{formatCompactDateTimeLima(row.updatedAt)}</span>
          <span className={styles.productSubtext}>{row.updatedBy}</span>
        </div>
      ),
    },
    {
      id: 'actions',
      header: 'Acciones',
      align: 'right',
      render: (row) => (
        <Link
          href={`/promotions/${row.id}`}
          className={styles.actionLink}
          aria-label={`Ver o editar promoción ${row.code}`}
        >
          <EditIcon />
          <span>Editar</span>
        </Link>
      ),
    },
  ];

  const items = result?.items ?? [];
  const emptyMessage = hasActiveFilters
    ? 'No se encontraron promociones que coincidan con los filtros seleccionados.'
    : 'Aún no hay promociones registradas en el sistema.';

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>Promociones</h1>
            <div className={styles.infoWrapper}>
              <button
                type="button"
                className={styles.infoButton}
                aria-label="Información sobre el listado de promociones"
                aria-describedby="promotions-list-info-tooltip"
              >
                <InfoIcon size={16} />
              </button>
              <div id="promotions-list-info-tooltip" role="tooltip" className={styles.infoTooltip}>
                Catálogo centralizado de reglas comerciales registradas. Cada fila muestra su
                vigencia temporal (America/Lima) separada de su habilitación operativa.
              </div>
            </div>
          </div>
          <p className={styles.subtitle}>
            Consulta, filtra y administra reglas de descuento por categoría o producto.
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link href="/promotions/new" className={styles.primaryCta}>
            <PlusIcon />
            <span>Nueva promoción</span>
          </Link>
        </div>
      </div>

      <section className={styles.listCard} aria-label="Listado y filtros de promociones">
        <div className={styles.filtersSection} role="region" aria-label="Filtros de búsqueda">
          <div className={styles.searchHeaderRow}>
            <div className={styles.searchField}>
              <label htmlFor="filter-search" className={styles.filterLabel}>
                Buscar
              </label>
              <SearchInput
                id="filter-search"
                value={query.q ?? ''}
                placeholder="Buscar por código o nombre..."
                ariaLabel="Buscar promociones por código o nombre"
                disabled={isPending}
                onSearchChange={(q) =>
                  handleFilterChange({
                    q: q || undefined,
                  })
                }
              />
            </div>

            <Tooltip content="Limpiar filtros" placement="bottom" align="end">
              <button
                type="button"
                className={styles.clearFiltersButton}
                aria-label="Limpiar filtros"
                disabled={!hasActiveFilters || isPending}
                onClick={handleClearFilters}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M13.013 3H2l8 9.46V19l4 2v-8.54l.9-1.055" />
                  <path d="m22 3-5 5" />
                  <path d="m17 3 5 5" />
                </svg>
              </button>
            </Tooltip>
          </div>

          <div className={styles.filtersGrid}>
            <div className={styles.filterField}>
              <label htmlFor="filter-category" className={styles.filterLabel}>
                Categoría
              </label>
              <Select
                id="filter-category"
                value={query.category ?? ''}
                disabled={isPending}
                onChange={(event) =>
                  handleFilterChange({
                    category: event.target.value || undefined,
                  })
                }
              >
                <option value="">Todas</option>
                {PROMOTION_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {PROMOTION_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </Select>
            </div>

            <div className={styles.filterField}>
              <label htmlFor="filter-type" className={styles.filterLabel}>
                Tipo
              </label>
              <Select
                id="filter-type"
                value={query.type ?? ''}
                disabled={isPending}
                onChange={(event) =>
                  handleFilterChange({
                    type: (event.target.value || undefined) as ListPromotionsQuery['type'],
                  })
                }
              >
                <option value="">Todos</option>
                {PROMOTION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {PROMOTION_TYPE_LABELS[type]}
                  </option>
                ))}
              </Select>
            </div>

            <div className={styles.filterField}>
              <label htmlFor="filter-status" className={styles.filterLabel}>
                Estado
              </label>
              <Select
                id="filter-status"
                value={query.status ?? ''}
                disabled={isPending}
                onChange={(event) =>
                  handleFilterChange({
                    status: (event.target.value || undefined) as ListPromotionsQuery['status'],
                  })
                }
              >
                <option value="">Todos</option>
                <option value="ACTIVA">Activa</option>
                <option value="INACTIVA">Inactiva</option>
              </Select>
            </div>

            <div className={styles.filterField}>
              <label htmlFor="filter-validity" className={styles.filterLabel}>
                Vigencia
              </label>
              <Select
                id="filter-validity"
                value={query.validity ?? ''}
                disabled={isPending}
                onChange={(event) =>
                  handleFilterChange({
                    validity: (event.target.value || undefined) as ListPromotionsQuery['validity'],
                  })
                }
              >
                <option value="">Todas</option>
                {PROMOTION_VALIDITY_STATUSES.map((validity) => (
                  <option key={validity} value={validity}>
                    {PROMOTION_VALIDITY_LABELS[validity]}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>

        <div className={styles.tableSection} role="region" aria-label="Resultados de promociones">
          {errorMessage ? (
            <div role="alert" className={styles.errorBanner}>
              <div>
                <strong className={styles.errorTitle}>No se pudo cargar el listado</strong>
                <p className={styles.errorText}>{errorMessage}</p>
              </div>
              <Button
                type="button"
                variant="secondary"
                disabled={isPending}
                onClick={() => startTransition(() => router.refresh())}
              >
                <RefreshIcon />
                <span>Reintentar</span>
              </Button>
            </div>
          ) : null}

          <div className={styles.desktopTableWrapper}>
            <DataTable<PromotionDto>
              caption="Listado de promociones registradas"
              visuallyHideCaption
              embedded
              columns={columns}
              rows={items}
              rowKey={(row) => String(row.id)}
              loading={isPending}
              loadingMessage="Actualizando listado de promociones..."
              emptyMessage={emptyMessage}
            />
          </div>

          <div className={styles.mobileCardsList}>
            {isPending ? (
              <p className={styles.mobileStateText} aria-busy="true">
                Actualizando listado de promociones...
              </p>
            ) : items.length === 0 ? (
              <p className={styles.mobileStateText}>{emptyMessage}</p>
            ) : (
              <ul className={styles.mobileCardsUl}>
                {items.map((row) => (
                  <li key={row.id} className={styles.mobileCard}>
                    <div className={styles.mobileCardTop}>
                      <Link href={`/promotions/${row.id}`} className={styles.codeLink}>
                        {row.code}
                      </Link>
                      <div className={styles.mobileCardBadges}>
                        <StatusBadge
                          tone={PROMOTION_VALIDITY_TONES[row.validityStatus]}
                          monochromeLabel
                        >
                          {PROMOTION_VALIDITY_LABELS[row.validityStatus]}
                        </StatusBadge>
                        <StatusBadge tone={row.isActive ? 'success' : 'neutral'}>
                          {row.isActive ? 'Activa' : 'Inactiva'}
                        </StatusBadge>
                      </div>
                    </div>

                    <div className={styles.mobileCardBody}>
                      <p className={styles.mobileCardName}>{row.name}</p>
                      <div className={styles.mobileCardMetaGrid}>
                        <div className={styles.mobileMetaItem}>
                          <span className={styles.mobileMetaLabel}>Categoría / Producto</span>
                          <span className={styles.mobileMetaValue}>
                            {getCategoryLabel(row.category)}
                            {row.productCode ? ` · ${row.productCode}` : ''}
                          </span>
                        </div>
                        <div className={styles.mobileMetaItem}>
                          <span className={styles.mobileMetaLabel}>Mecánica</span>
                          <span className={styles.mobileMetaValue}>
                            {formatPromotionParametersSummary(row.parameters)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className={styles.mobileCardFooter}>
                      <span className={styles.mobileCardUpdated}>
                        {formatCompactDateTimeLima(row.updatedAt)} · {row.updatedBy}
                      </span>
                      <Link
                        href={`/promotions/${row.id}`}
                        className={styles.actionLink}
                        aria-label={`Ver o editar promoción ${row.code}`}
                      >
                        <EditIcon />
                        <span>Editar</span>
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {!isPending && items.length === 0 && !errorMessage ? (
            <div className={styles.emptyActions}>
              {hasActiveFilters ? (
                <Button type="button" variant="secondary" onClick={handleClearFilters}>
                  Limpiar filtros
                </Button>
              ) : (
                <Link href="/promotions/new" className={styles.secondaryCta}>
                  <PlusIcon />
                  <span>Crear primera promoción</span>
                </Link>
              )}
            </div>
          ) : null}

          {result && result.total > 0 ? (
            <div className={styles.paginationFooter}>
              <PaginationControls
                page={result.page}
                totalPages={result.totalPages}
                total={result.total}
                itemLabel="promociones"
                isLoading={isPending}
                pageSize={query.pageSize}
                onPageSizeChange={(nextSize) =>
                  handleFilterChange({
                    pageSize: nextSize,
                  })
                }
                onPageChange={(nextPage) =>
                  navigateWithQuery({
                    ...query,
                    page: nextPage,
                  })
                }
              />
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
