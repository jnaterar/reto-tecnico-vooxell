'use client';

import type { ReactElement, ReactNode } from 'react';
import styles from './DataTable.module.css';

export type DataTableAlign = 'left' | 'center' | 'right';

export interface DataTableColumn<T> {
  readonly id: string;
  readonly header: ReactNode;
  readonly align?: DataTableAlign;
  readonly headerClassName?: string;
  readonly cellClassName?: string;
  readonly render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  readonly caption: string;
  readonly columns: readonly DataTableColumn<T>[];
  readonly rows: readonly T[];
  readonly rowKey: (row: T) => string;
  readonly loading?: boolean;
  readonly loadingMessage?: string;
  readonly emptyMessage?: string;
  readonly visuallyHideCaption?: boolean;
  readonly embedded?: boolean;
  readonly className?: string;
}

const ALIGN_CLASSES: Record<DataTableAlign, string> = {
  left: styles.alignLeft ?? '',
  center: styles.alignCenter ?? '',
  right: styles.alignRight ?? '',
};

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  loading = false,
  loadingMessage = 'Cargando datos...',
  emptyMessage = 'No hay registros para mostrar.',
  visuallyHideCaption = false,
  embedded = false,
  className,
}: DataTableProps<T>): ReactElement {
  const containerClassName = [styles.container, className].filter(Boolean).join(' ');
  const wrapperClassName = [styles.wrapper, embedded ? styles.wrapperEmbedded : undefined]
    .filter(Boolean)
    .join(' ');
  const colSpan = Math.max(columns.length, 1);

  return (
    <div className={containerClassName}>
      {loading && rows.length > 0 ? (
        <p className={styles.loadingBanner} role="status">
          {loadingMessage}
        </p>
      ) : null}
      <div className={wrapperClassName}>
        <div className={styles.scrollContainer} role="region" aria-label={caption} tabIndex={0}>
          <table className={styles.table} aria-busy={loading || undefined}>
            <caption className={visuallyHideCaption ? styles.captionSrOnly : styles.caption}>
              {caption}
            </caption>
            <thead>
              <tr>
                {columns.map((column) => {
                  const headerClassName = [
                    styles.headerCell,
                    ALIGN_CLASSES[column.align ?? 'left'],
                    column.headerClassName,
                  ]
                    .filter(Boolean)
                    .join(' ');

                  return (
                    <th key={column.id} scope="col" className={headerClassName}>
                      {column.header}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} className={styles.stateCell}>
                    {loadingMessage}
                  </td>
                </tr>
              ) : null}
              {!loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} className={styles.stateCell}>
                    {emptyMessage}
                  </td>
                </tr>
              ) : null}
              {rows.map((row) => (
                <tr key={rowKey(row)} className={styles.row}>
                  {columns.map((column) => {
                    const cellClassName = [
                      styles.cell,
                      ALIGN_CLASSES[column.align ?? 'left'],
                      column.cellClassName,
                    ]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <td key={column.id} className={cellClassName}>
                        {column.render(row)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
