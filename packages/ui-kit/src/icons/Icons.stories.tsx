import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../components/Button.js';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  EditIcon,
  InfoIcon,
  PlusIcon,
  RefreshIcon,
  SaveIcon,
  type IconProps,
} from './index.js';

const ICON_ENTRIES = [
  { name: 'PlusIcon', Component: PlusIcon, usage: 'Crear registro' },
  { name: 'SaveIcon', Component: SaveIcon, usage: 'Guardar cambios' },
  { name: 'RefreshIcon', Component: RefreshIcon, usage: 'Actualizar / Recalcular' },
  { name: 'ArrowLeftIcon', Component: ArrowLeftIcon, usage: 'Volver / Anterior' },
  { name: 'ArrowRightIcon', Component: ArrowRightIcon, usage: 'Siguiente' },
  { name: 'EditIcon', Component: EditIcon, usage: 'Ver / Editar' },
  { name: 'InfoIcon', Component: InfoIcon, usage: 'Ayuda contextual' },
  { name: 'ChevronDownIcon', Component: ChevronDownIcon, usage: 'Desplegable / Selector' },
  { name: 'CheckIcon', Component: CheckIcon, usage: 'Confirmado / Seleccionado' },
  { name: 'CalendarIcon', Component: CalendarIcon, usage: 'Selector de fecha' },
] as const;

const meta: Meta<IconProps> = {
  title: 'Componentes/Iconos SVGR',
  component: PlusIcon,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Iconos SVG propios transformados a componentes React mediante `vite-plugin-svgr`. Heredan `currentColor` y se marcan como decorativos (`aria-hidden="true"`, `focusable="false"`) salvo que se especifique `title`.',
      },
    },
  },
  argTypes: {
    size: {
      control: { type: 'number', min: 12, max: 48, step: 2 },
      description: 'Tamaño en píxeles o unidad CSS aplicado a `width` y `height`.',
    },
    title: {
      control: 'text',
      description:
        'Título accesible opcional. Si se omite, el icono es decorativo (`aria-hidden="true"`).',
    },
  },
  args: {
    size: 20,
  },
};

export default meta;
type Story = StoryObj<IconProps>;

export const Galeria: Story = {
  render: ({ size }) => (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
        gap: '0.75rem',
      }}
    >
      {ICON_ENTRIES.map(({ name, Component, usage }) => (
        <div
          key={name}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            padding: '0.75rem',
            border: '1px solid var(--pc-color-border, #d5dce6)',
            borderRadius: 'var(--pc-radius-md, 6px)',
            backgroundColor: 'var(--pc-color-surface, #ffffff)',
          }}
        >
          <Component size={size} />
          <div style={{ display: 'grid', gap: '0.125rem' }}>
            <strong style={{ fontSize: '0.875rem' }}>{name}</strong>
            <span style={{ fontSize: '0.75rem', color: 'var(--pc-color-text-muted, #475569)' }}>
              {usage}
            </span>
          </div>
        </div>
      ))}
    </div>
  ),
};

export const HerenciaCurrentColor: Story = {
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center' }}>
      <span
        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', color: '#143d73' }}
      >
        <PlusIcon size={20} />
        <span>Color primario</span>
      </span>
      <span
        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', color: '#166534' }}
      >
        <SaveIcon size={20} />
        <span>Color éxito</span>
      </span>
      <span
        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', color: '#991b1b' }}
      >
        <RefreshIcon size={20} />
        <span>Color alerta</span>
      </span>
    </div>
  ),
};

export const DecorativoVsSignificativo: Story = {
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center' }}>
      <Button type="button" variant="primary">
        <PlusIcon />
        <span>Icono decorativo junto a texto</span>
      </Button>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
        <RefreshIcon size={20} title="Actualizar estado de ejecución" />
        <span>Icono significativo (`role=&quot;img&quot;` + `aria-label`)</span>
      </span>
    </div>
  ),
};
