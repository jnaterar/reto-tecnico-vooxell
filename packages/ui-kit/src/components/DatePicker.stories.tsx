import type { Meta, StoryObj } from '@storybook/react-vite';
import { DatePicker } from './DatePicker.js';

const meta: Meta<typeof DatePicker> = {
  title: 'Componentes/DatePicker',
  component: DatePicker,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Selector de fecha calendario propio del kit con formato visual `DD/MM/YYYY` y valor ISO `YYYY-MM-DD`, compatible con `register()` de React Hook Form, `aria-invalid` y estado deshabilitado.',
      },
    },
  },
  argTypes: {
    placeholder: {
      control: 'text',
      description: 'Texto mostrado cuando no hay fecha seleccionada.',
    },
    disabled: {
      control: 'boolean',
      description: 'Deshabilita la apertura del calendario.',
    },
    'aria-invalid': {
      control: 'boolean',
      description: 'Marca el campo en estado de error accesible.',
    },
  },
  args: {
    placeholder: 'Selecciona una fecha',
    disabled: false,
    'aria-invalid': false,
  },
};

export default meta;
type Story = StoryObj<typeof DatePicker>;

export const Predeterminado: Story = {
  render: (args) => (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.375rem',
        maxWidth: '320px',
        minHeight: '340px',
      }}
    >
      <label htmlFor="story-datepicker-default" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
        Vigente desde
      </label>
      <DatePicker {...args} id="story-datepicker-default" defaultValue="2026-12-07" />
    </div>
  ),
};

export const Estados: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: '1rem', maxWidth: '360px', minHeight: '360px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label htmlFor="story-datepicker-empty" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Sin selección
        </label>
        <DatePicker id="story-datepicker-empty" />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label htmlFor="story-datepicker-error" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Con error (aria-invalid)
        </label>
        <DatePicker
          id="story-datepicker-error"
          defaultValue="2026-12-01"
          aria-invalid="true"
          aria-describedby="story-datepicker-error-msg"
        />
        <span id="story-datepicker-error-msg" style={{ fontSize: '0.8125rem', color: '#991b1b' }}>
          La fecha de fin no puede ser anterior al inicio.
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label
          htmlFor="story-datepicker-disabled"
          style={{ fontSize: '0.875rem', fontWeight: 600 }}
        >
          Deshabilitado
        </label>
        <DatePicker id="story-datepicker-disabled" defaultValue="2026-12-31" disabled />
      </div>
    </div>
  ),
};
