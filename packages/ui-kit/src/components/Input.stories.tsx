import type { Meta, StoryObj } from '@storybook/react-vite';
import { Input } from './Input.js';

const meta: Meta<typeof Input> = {
  title: 'Componentes/Input',
  component: Input,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Campo de entrada de texto del kit compatible con `ref` nativo de React 19 (React Hook Form), estado de error (`aria-invalid="true"`), deshabilitado y tipos nativos como `date`.',
      },
    },
  },
  argTypes: {
    type: {
      control: 'select',
      options: ['text', 'date', 'number', 'email'],
      description: 'Tipo nativo del elemento `<input>`.',
    },
    placeholder: {
      control: 'text',
      description: 'Texto guía cuando el campo está vacío.',
    },
    disabled: {
      control: 'boolean',
      description: 'Deshabilita la edición del campo.',
    },
    'aria-invalid': {
      control: 'boolean',
      description: 'Marca el campo en estado de error accesible.',
    },
  },
  args: {
    type: 'text',
    placeholder: 'Ej. VERANO2026',
    disabled: false,
    'aria-invalid': false,
  },
};

export default meta;
type Story = StoryObj<typeof Input>;

export const Predeterminado: Story = {
  render: (args) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', maxWidth: '320px' }}>
      <label htmlFor="story-input-default" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
        Código de promoción
      </label>
      <Input {...args} id="story-input-default" />
    </div>
  ),
};

export const Estados: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: '1rem', maxWidth: '360px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label htmlFor="story-input-normal" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Normal
        </label>
        <Input id="story-input-normal" placeholder="15.00" inputMode="decimal" />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label htmlFor="story-input-error" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Con error (aria-invalid)
        </label>
        <Input
          id="story-input-error"
          defaultValue="120.00"
          aria-invalid="true"
          aria-describedby="story-input-error-msg"
        />
        <span id="story-input-error-msg" style={{ fontSize: '0.8125rem', color: '#991b1b' }}>
          El porcentaje no puede superar 90.00.
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label htmlFor="story-input-disabled" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Deshabilitado
        </label>
        <Input id="story-input-disabled" defaultValue="PROMO_FIJA" disabled />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label htmlFor="story-input-date" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Fecha nativa (type=&quot;date&quot;)
        </label>
        <Input id="story-input-date" type="date" defaultValue="2026-12-01" />
      </div>
    </div>
  ),
};
