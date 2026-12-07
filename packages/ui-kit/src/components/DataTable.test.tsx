import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { DataTable, type DataTableColumn } from './DataTable';
import { StatusBadge } from './StatusBadge';

interface TaskRow {
  readonly id: string;
  readonly title: string;
  readonly stateLabel: string;
}

interface InvoiceRow {
  readonly invoiceNumber: string;
  readonly totalAmount: string;
  readonly paid: boolean;
}

describe('DataTable', () => {
  it('renderiza estructura semántica, caption, encabezados, filas y acciones accesibles', async () => {
    const user = userEvent.setup();
    const onInspect = vi.fn();

    const columns: readonly DataTableColumn<TaskRow>[] = [
      { id: 'title', header: 'Tarea', render: (row) => row.title },
      {
        id: 'state',
        header: 'Estado',
        render: (row) => <StatusBadge tone="info">{row.stateLabel}</StatusBadge>,
      },
      {
        id: 'actions',
        header: 'Acciones',
        align: 'right',
        render: (row) => (
          <Button type="button" variant="secondary" onClick={() => onInspect(row.id)}>
            Revisar {row.title}
          </Button>
        ),
      },
    ];

    const rows: readonly TaskRow[] = [
      { id: 't-1', title: 'Validar inventario', stateLabel: 'En revisión' },
      { id: 't-2', title: 'Publicar catálogo', stateLabel: 'Listo' },
    ];

    render(
      <DataTable
        caption="Listado de tareas"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
      />,
    );

    const table = screen.getByRole('table', { name: 'Listado de tareas' });
    expect(table).toBeInTheDocument();

    const columnHeaders = within(table).getAllByRole('columnheader');
    expect(columnHeaders.map((header) => header.textContent)).toEqual([
      'Tarea',
      'Estado',
      'Acciones',
    ]);

    const bodyRows = within(table).getAllByRole('row');
    expect(bodyRows).toHaveLength(3);

    const actionButton = screen.getByRole('button', { name: 'Revisar Validar inventario' });
    await user.click(actionButton);
    expect(onInspect).toHaveBeenCalledWith('t-1');
  });

  it('soporta un segundo modelo de datos distinto con tipos estrictos', () => {
    const columns: readonly DataTableColumn<InvoiceRow>[] = [
      { id: 'number', header: 'Comprobante', render: (row) => row.invoiceNumber },
      { id: 'total', header: 'Total', align: 'right', render: (row) => row.totalAmount },
      {
        id: 'paid',
        header: 'Pago',
        render: (row) => (
          <StatusBadge tone={row.paid ? 'success' : 'warning'}>
            {row.paid ? 'Pagado' : 'Pendiente'}
          </StatusBadge>
        ),
      },
    ];

    const rows: readonly InvoiceRow[] = [
      { invoiceNumber: 'F001-0042', totalAmount: 'S/ 150.00', paid: true },
    ];

    render(
      <DataTable
        caption="Comprobantes recientes"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.invoiceNumber}
      />,
    );

    expect(screen.getByText('F001-0042')).toBeInTheDocument();
    expect(screen.getByText('Pagado')).toBeInTheDocument();
  });

  it('muestra estados loading y empty accesibles', () => {
    const columns: readonly DataTableColumn<TaskRow>[] = [
      { id: 'title', header: 'Tarea', render: (row) => row.title },
    ];

    const { rerender } = render(
      <DataTable
        caption="Tabla de prueba"
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        loading
        loadingMessage="Cargando registros..."
      />,
    );

    const table = screen.getByRole('table', { name: 'Tabla de prueba' });
    expect(table).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Cargando registros...')).toBeInTheDocument();

    rerender(
      <DataTable
        caption="Tabla de prueba"
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        loading={false}
        emptyMessage="Sin resultados disponibles."
      />,
    );

    expect(table).not.toHaveAttribute('aria-busy');
    expect(screen.getByText('Sin resultados disponibles.')).toBeInTheDocument();
  });

  it('mantiene el nombre accesible de la tabla cuando visuallyHideCaption es true', () => {
    const columns: readonly DataTableColumn<TaskRow>[] = [
      { id: 'title', header: 'Tarea', render: (row) => row.title },
    ];
    const rows: readonly TaskRow[] = [{ id: 't-1', title: 'Validar precios', stateLabel: 'Ok' }];

    render(
      <DataTable
        caption="Promociones registradas"
        visuallyHideCaption
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
      />,
    );

    const table = screen.getByRole('table', { name: 'Promociones registradas' });
    expect(table).toBeInTheDocument();
  });

  it('detecta errores de tipado en columnas y rowKey', () => {
    const invoiceColumns: readonly DataTableColumn<InvoiceRow>[] = [
      { id: 'number', header: 'Comprobante', render: (row) => row.invoiceNumber },
    ];
    const taskRows: readonly TaskRow[] = [{ id: '1', title: 'Tarea', stateLabel: 'Ok' }];

    const mismatched = (
      <DataTable<TaskRow>
        caption="Incompatible"
        // @ts-expect-error columnas de InvoiceRow no deben aceptarse para TaskRow
        columns={invoiceColumns}
        rows={taskRows}
        rowKey={(row) => row.id}
      />
    );

    // @ts-expect-error falta rowKey obligatorio
    const missingRowKey = <DataTable caption="Sin key" columns={invoiceColumns} rows={[]} />;

    expect(mismatched).toBeDefined();
    expect(missingRowKey).toBeDefined();
  });
});
