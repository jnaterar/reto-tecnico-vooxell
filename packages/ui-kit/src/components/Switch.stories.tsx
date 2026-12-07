import type { Meta, StoryObj } from '@storybook/react-vite';
import { Switch } from './Switch.js';

const meta: Meta<typeof Switch> = {
  title: 'Componentes/Switch',
  component: Switch,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Interruptor tipo píldora accesible del kit (`type="checkbox"` y `role="switch"` fijos) compatible con `ref` nativo de React 19, `aria-invalid` y estado deshabilitado.',
      },
    },
  },
  argTypes: {
    checked: {
      control: 'boolean',
      description: 'Estado encendido/apagado (controlado).',
    },
    disabled: {
      control: 'boolean',
      description: 'Deshabilita la interacción con el interruptor.',
    },
    'aria-invalid': {
      control: 'boolean',
      description: 'Marca el interruptor en estado de error accesible.',
    },
  },
  args: {
    disabled: false,
    'aria-invalid': false,
  },
};

export default meta;
type Story = StoryObj<typeof Switch>;

export const Predeterminado: Story = {
  render: (args) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
      <Switch {...args} id="story-switch-default" defaultChecked />
      <label htmlFor="story-switch-default" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
        Promoción activa
      </label>
    </div>
  ),
};

export const Estados: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: '0.875rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Switch id="story-sw-off" />
        <label htmlFor="story-sw-off" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Apagado
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Switch id="story-sw-on" defaultChecked />
        <label htmlFor="story-sw-on" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Encendido
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Switch id="story-sw-invalid" aria-invalid="true" />
        <label htmlFor="story-sw-invalid" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Con error (aria-invalid)
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Switch id="story-sw-disabled" disabled />
        <label htmlFor="story-sw-disabled" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Deshabilitado apagado
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Switch id="story-sw-disabled-on" disabled defaultChecked />
        <label htmlFor="story-sw-disabled-on" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Deshabilitado encendido
        </label>
      </div>
    </div>
  ),
};
