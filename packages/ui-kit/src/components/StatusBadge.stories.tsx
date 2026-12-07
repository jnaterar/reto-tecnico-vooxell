import type { Meta, StoryObj } from '@storybook/react-vite';
import { StatusBadge } from './StatusBadge.js';

const meta: Meta<typeof StatusBadge> = {
  title: 'Componentes/StatusBadge',
  component: StatusBadge,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Insignia de estado con indicador visual decorativo (`aria-hidden="true"`) y etiqueta textual obligatoria para comunicar significado sin depender únicamente del color.',
      },
    },
  },
  argTypes: {
    tone: {
      control: 'select',
      options: ['neutral', 'info', 'success', 'warning', 'danger'],
      description: 'Tono semántico de la insignia.',
    },
    children: {
      control: 'text',
      description: 'Texto visible que describe el estado.',
    },
  },
  args: {
    tone: 'success',
    children: 'Activa',
  },
};

export default meta;
type Story = StoryObj<typeof StatusBadge>;

export const Interactivo: Story = {};

export const EstadosDePromocion: Story = {
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
      <StatusBadge tone="success">Activa</StatusBadge>
      <StatusBadge tone="neutral">Inactiva</StatusBadge>
      <StatusBadge tone="success">Vigente</StatusBadge>
      <StatusBadge tone="info">Futura</StatusBadge>
      <StatusBadge tone="neutral">Vencida</StatusBadge>
    </div>
  ),
};

export const EstadosDeRecalculo: Story = {
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
      <StatusBadge tone="warning">PENDIENTE</StatusBadge>
      <StatusBadge tone="info">EN_CURSO</StatusBadge>
      <StatusBadge tone="success">OK</StatusBadge>
      <StatusBadge tone="danger">ERROR</StatusBadge>
    </div>
  ),
};
