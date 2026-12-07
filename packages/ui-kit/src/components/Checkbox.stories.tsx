import type { Meta, StoryObj } from '@storybook/react-vite';
import { Checkbox } from './Checkbox.js';

const meta: Meta<typeof Checkbox> = {
  title: 'Componentes/Checkbox',
  component: Checkbox,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Casilla de verificación accesible del kit (`type="checkbox"` fijo) compatible con `ref` nativo de React 19, `aria-invalid` y estado deshabilitado.',
      },
    },
  },
  argTypes: {
    checked: {
      control: 'boolean',
      description: 'Estado marcado (controlado).',
    },
    disabled: {
      control: 'boolean',
      description: 'Deshabilita la interacción con la casilla.',
    },
    'aria-invalid': {
      control: 'boolean',
      description: 'Marca la casilla en estado de error accesible.',
    },
  },
  args: {
    disabled: false,
    'aria-invalid': false,
  },
};

export default meta;
type Story = StoryObj<typeof Checkbox>;

export const Predeterminado: Story = {
  render: (args) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
      <Checkbox {...args} id="story-checkbox-default" defaultChecked />
      <label htmlFor="story-checkbox-default" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
        Promoción activa
      </label>
    </div>
  ),
};

export const Estados: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: '0.875rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Checkbox id="story-cb-unchecked" />
        <label htmlFor="story-cb-unchecked" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Sin marcar
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Checkbox id="story-cb-checked" defaultChecked />
        <label htmlFor="story-cb-checked" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Marcado
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Checkbox id="story-cb-invalid" aria-invalid="true" />
        <label htmlFor="story-cb-invalid" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Con error (aria-invalid)
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Checkbox id="story-cb-disabled" disabled />
        <label htmlFor="story-cb-disabled" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Deshabilitado sin marcar
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Checkbox id="story-cb-disabled-checked" disabled defaultChecked />
        <label
          htmlFor="story-cb-disabled-checked"
          style={{ fontSize: '0.875rem', fontWeight: 600 }}
        >
          Deshabilitado marcado
        </label>
      </div>
    </div>
  ),
};
