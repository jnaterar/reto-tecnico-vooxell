import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlusIcon, SaveIcon } from '../icons/index.js';
import { Button } from './Button.js';

const meta: Meta<typeof Button> = {
  title: 'Componentes/Button',
  component: Button,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Botón accesible del kit con variantes `primary` y `secondary`, soporte de estado `loading` (`aria-busy`), deshabilitado y contenido mixto con iconos SVGR.',
      },
    },
  },
  argTypes: {
    variant: {
      control: 'inline-radio',
      options: ['primary', 'secondary'],
      description: 'Variante visual del botón.',
    },
    type: {
      control: 'inline-radio',
      options: ['button', 'submit', 'reset'],
      description: 'Atributo HTML `type` del botón.',
    },
    disabled: {
      control: 'boolean',
      description: 'Deshabilita la interacción del botón.',
    },
    loading: {
      control: 'boolean',
      description: 'Activa el estado de carga (`aria-busy="true"` y bloquea clics).',
    },
    loadingText: {
      control: 'text',
      description: 'Texto visible mientras `loading` es verdadero.',
    },
    children: {
      control: 'text',
      description: 'Contenido visible del botón.',
    },
  },
  args: {
    variant: 'primary',
    type: 'button',
    disabled: false,
    loading: false,
    loadingText: 'Procesando...',
    children: 'Guardar cambios',
  },
};

export default meta;
type Story = StoryObj<typeof Button>;

export const Primario: Story = {};

export const Secundario: Story = {
  args: {
    variant: 'secondary',
    children: 'Cancelar',
  },
};

export const Deshabilitado: Story = {
  args: {
    variant: 'primary',
    disabled: true,
    children: 'Acción no disponible',
  },
};

export const Cargando: Story = {
  args: {
    variant: 'primary',
    loading: true,
    loadingText: 'Guardando...',
    children: 'Guardar cambios',
  },
};

export const ConIconoYTexto: Story = {
  render: (args) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
      <Button {...args} variant="primary">
        <PlusIcon />
        <span>Nueva promoción</span>
      </Button>
      <Button {...args} variant="secondary">
        <SaveIcon />
        <span>Guardar borrador</span>
      </Button>
    </div>
  ),
};

export const EstadosYFoco: Story = {
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
      <Button variant="primary">Primario</Button>
      <Button variant="secondary">Secundario</Button>
      <Button variant="primary" disabled>
        Deshabilitado
      </Button>
      <Button variant="secondary" loading loadingText="Cargando...">
        Actualizar
      </Button>
      <Button variant="primary">
        <PlusIcon />
        <span>Crear</span>
      </Button>
    </div>
  ),
};
