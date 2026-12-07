'use client';

import { useId } from 'react';
import { ArrowLeftIcon, ArrowRightIcon, Button } from '@promotion-console/ui-kit';
import styles from './PaginationControls.module.css';

export interface PaginationControlsProps {
  readonly page: number;
  readonly totalPages: number;
  readonly total: number;
  readonly itemLabel?: string;
  readonly isLoading?: boolean;
  readonly onPageChange: (nextPage: number) => void;
  readonly pageSize?: number;
  readonly pageSizeOptions?: readonly number[];
  readonly onPageSizeChange?: (nextSize: number) => void;
}

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

export function PaginationControls({
  page,
  totalPages,
  total,
  itemLabel = 'registros',
  isLoading = false,
  onPageChange,
  pageSize,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  onPageSizeChange,
}: PaginationControlsProps) {
  const pageSizeSelectId = useId();
  const safeTotalPages = Math.max(1, totalPages);
  const canGoPrev = page > 1 && !isLoading;
  const canGoNext = page < safeTotalPages && !isLoading;

  return (
    <nav className={styles.pagination} aria-label="Paginación">
      <p className={styles.summary}>
        Página <strong>{page}</strong> de <strong>{safeTotalPages}</strong> ·{' '}
        <span>
          {total} {itemLabel}
        </span>
      </p>

      <div className={styles.actions}>
        {pageSize !== undefined && onPageSizeChange !== undefined ? (
          <div className={styles.pageSizeControl}>
            <label htmlFor={pageSizeSelectId} className={styles.pageSizeLabel}>
              Filas por página
            </label>
            <select
              id={pageSizeSelectId}
              className={styles.pageSizeSelect}
              value={String(pageSize)}
              disabled={isLoading}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
            >
              {pageSizeOptions.map((option) => (
                <option key={option} value={String(option)}>
                  {option}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className={styles.navButtons}>
          <Button
            type="button"
            variant="secondary"
            disabled={!canGoPrev}
            onClick={() => onPageChange(page - 1)}
          >
            <ArrowLeftIcon />
            <span>Anterior</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!canGoNext}
            onClick={() => onPageChange(page + 1)}
          >
            <span>Siguiente</span>
            <ArrowRightIcon />
          </Button>
        </div>
      </div>
    </nav>
  );
}
