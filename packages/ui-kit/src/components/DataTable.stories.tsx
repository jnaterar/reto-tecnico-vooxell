import { useState, type ReactElement } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowLeftIcon, ArrowRightIcon, EditIcon } from '../icons/index.js';
import { Button } from './Button.js';
import { DataTable, type DataTableColumn } from './DataTable.js';
import { StatusBadge, type StatusBadgeTone } from './StatusBadge.js';

interface SampleItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly category: string;
  readonly statusLabel: string;
  readonly statusTone: StatusBadgeTone;
  readonly totalText: string;
}

const SAMPLE_ROWS: readonly SampleItem[] = [
  {
    id: '1',
    code: 'REGLA-001',
    name: 'Descuento de temporada en abarrotes',
    category: 'Abarrotes',
    statusLabel: 'Activa',
    statusTone: 'success',
    totalText: '15.00 %',
  },
  {
    id: '2',
    code: 'REGLA-002',
    name: 'Rebaja fija en bebidas familiares',
    category: 'Bebidas',
    statusLabel: 'Pendiente',
    statusTone: 'warning',
    totalText: 'S/ 12.50',
  },
  {
    id: '3',
    code: 'REGLA-003',
    name: 'Campaña programada de limpieza',
    category: 'Limpieza',
    statusLabel: 'Futura',
    statusTone: 'info',
    totalText: 'S/ 18.90',
  },
  {
    id: '4',
    code: 'REGLA-004',
    name: 'Liquidación de verano vencida',
    category: 'Cuidado personal',
    statusLabel: 'Vencida',
    statusTone: 'neutral',
    totalText: '20.00 %',
  },
  {
    id: '5',
    code: 'REGLA-005',
    name: 'Ajuste con observación de vigencia',
    category: 'Lácteos',
    statusLabel: 'Con error',
    statusTone: 'danger',
    totalText: 'S/ 8.00',
  },
];

const SAMPLE_COLUMNS: readonly DataTableColumn<SampleItem>[] = [
  {
    id: 'code',
    header: 'Código',
    render: (row) => <strong>{row.code}</strong>,
  },
  {
    id: 'name',
    header: 'Descripción',
    render: (row) => row.name,
  },
  {
    id: 'category',
    header: 'Categoría',
    render: (row) => row.category,
  },
  {
    id: 'status',
    header: 'Estado',
    align: 'center',
    render: (row) => <StatusBadge tone={row.statusTone}>{row.statusLabel}</StatusBadge>,
  },
  {
    id: 'benefit',
    header: 'Beneficio',
    align: 'right',
    render: (row) => row.totalText,
  },
  {
    id: 'actions',
    header: 'Acciones',
    align: 'right',
    render: (row) => (
      <Button type="button" variant="secondary" aria-label={`Editar ${row.code}`}>
        <EditIcon />
        <span>Editar</span>
      </Button>
    ),
  },
];

const meta: Meta<typeof DataTable<SampleItem>> = {
  title: 'Componentes/DataTable',
  component: DataTable<SampleItem>,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Tabla genérica tipada (`DataTable<T>`) con `caption`, cabeceras `scope="col"`, clave estable `rowKey`, estados `loading`/`empty` y región desplazable horizontalmente enfocable por teclado.',
      },
    },
  },
  argTypes: {
    caption: {
      control: 'text',
      description: 'Título accesible (`<caption>`) y etiqueta de la región desplazable.',
    },
    loading: {
      control: 'boolean',
      description: 'Muestra estado de carga inicial o banner de actualización.',
    },
    loadingMessage: {
      control: 'text',
      description: 'Mensaje mostrado mientras `loading` está activo.',
    },
    emptyMessage: {
      control: 'text',
      description: 'Mensaje mostrado cuando `rows` está vacío y `loading` es falso.',
    },
  },
  args: {
    caption: 'Listado de reglas comerciales de ejemplo',
    columns: SAMPLE_COLUMNS,
    rows: SAMPLE_ROWS.slice(0, 3),
    rowKey: (row) => row.id,
    loading: false,
    loadingMessage: 'Cargando datos...',
    emptyMessage: 'No hay registros para mostrar.',
  },
};

export default meta;
type Story = StoryObj<typeof DataTable<SampleItem>>;

export const ConDatosTipados: Story = {};

export const Vacia: Story = {
  args: {
    rows: [],
    emptyMessage: 'No se encontraron registros con los filtros seleccionados.',
  },
};

export const CargandoInicial: Story = {
  args: {
    rows: [],
    loading: true,
    loadingMessage: 'Cargando registros...',
  },
};

export const CargandoConFilas: Story = {
  args: {
    rows: SAMPLE_ROWS.slice(0, 3),
    loading: true,
    loadingMessage: 'Actualizando página...',
  },
};

function PaginatedExample(): ReactElement {
  const pageSize = 2;
  const [page, setPage] = useState(1);
  const totalPages = Math.ceil(SAMPLE_ROWS.length / pageSize);
  const start = (page - 1) * pageSize;
  const currentRows = SAMPLE_ROWS.slice(start, start + pageSize);

  return (
    <div style={{ display: 'grid', gap: '0.875rem' }}>
      <DataTable<SampleItem>
        caption="Ejemplo de paginación controlada fuera de DataTable"
        columns={SAMPLE_COLUMNS}
        rows={currentRows}
        rowKey={(row) => row.id}
      />
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
        }}
      >
        <span>
          Página <strong>{page}</strong> de <strong>{totalPages}</strong> · {SAMPLE_ROWS.length}{' '}
          registros
        </span>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <Button
            type="button"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            <ArrowLeftIcon />
            <span>Anterior</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={page >= totalPages}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
          >
            <span>Siguiente</span>
            <ArrowRightIcon />
          </Button>
        </div>
      </div>
    </div>
  );
}

export const PaginacionControlada: Story = {
  render: () => <PaginatedExample />,
};

export const VistaEstrechaConDesplazamiento: Story = {
  render: () => (
    <div style={{ maxWidth: '320px' }}>
      <DataTable<SampleItem>
        caption="Tabla en contenedor estrecho (320px) con scroll horizontal"
        columns={SAMPLE_COLUMNS}
        rows={SAMPLE_ROWS.slice(0, 3)}
        rowKey={(row) => row.id}
      />
    </div>
  ),
};
