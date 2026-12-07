'use client';

import type { SortDirection } from '@promotion-console/core/contracts';
import styles from './SortableHeader.module.css';

export function getNextSortDirection<TField extends string>(
  currentField: TField | undefined,
  currentDir: SortDirection | undefined,
  targetField: TField,
): SortDirection | undefined {
  if (currentField !== targetField) {
    return 'asc';
  }
  if (currentDir === 'asc') {
    return 'desc';
  }
  return undefined;
}

export interface SortableHeaderProps<TField extends string> {
  readonly label: string;
  readonly field: TField;
  readonly activeSortBy?: TField;
  readonly activeSortDir?: SortDirection;
  readonly disabled?: boolean;
  readonly onSort: (field: TField | undefined, nextDir: SortDirection | undefined) => void;
}

export function SortableHeader<TField extends string>({
  label,
  field,
  activeSortBy,
  activeSortDir,
  disabled = false,
  onSort,
}: SortableHeaderProps<TField>) {
  const isActive = activeSortBy === field && activeSortDir !== undefined;
  const indicator = !isActive ? null : activeSortDir === 'asc' ? '↑' : '↓';
  const stateDescription = !isActive
    ? 'sin ordenar'
    : activeSortDir === 'asc'
      ? 'orden ascendente'
      : 'orden descendente';

  return (
    <button
      type="button"
      className={isActive ? `${styles.sortButton} ${styles.sortButtonActive}` : styles.sortButton}
      disabled={disabled}
      aria-pressed={isActive}
      aria-label={`Ordenar por ${label} (${stateDescription})`}
      onClick={() => {
        const nextDir = getNextSortDirection(activeSortBy, activeSortDir, field);
        onSort(nextDir ? field : undefined, nextDir);
      }}
    >
      <span>{label}</span>
      {indicator ? (
        <span className={styles.indicatorActive} aria-hidden="true">
          {indicator}
        </span>
      ) : null}
    </button>
  );
}
