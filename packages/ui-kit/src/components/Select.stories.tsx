import type { Meta, StoryObj } from '@storybook/react-vite';
import { Select } from './Select.js';

const meta: Meta<typeof Select> = {
  title: 'Componentes/Select',
  component: Select,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Desplegable personalizado del kit (sin menú nativo del SO) que acepta `<option>` como hijos, soporta modo controlado y no controlado (React Hook Form), navegación completa por teclado, `aria-invalid` y estado deshabilitado.',
      },
    },
  },
  argTypes: {
    disabled: {
      control: 'boolean',
      description: 'Deshabilita la selección de opciones.',
    },
    'aria-invalid': {
      control: 'boolean',
      description: 'Marca el selector en estado de error accesible.',
    },
  },
  args: {
    disabled: false,
    'aria-invalid': false,
  },
};

export default meta;
type Story = StoryObj<typeof Select>;

export const Predeterminado: Story = {
  render: (args) => (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.375rem',
        maxWidth: '320px',
        minHeight: '220px',
      }}
    >
      <label htmlFor="story-select-default" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
        Categoría
      </label>
      <Select {...args} id="story-select-default" defaultValue="ABARROTES">
        <option value="">Todas</option>
        <option value="ABARROTES">Abarrotes</option>
        <option value="BEBIDAS">Bebidas</option>
        <option value="LACTEOS">Lácteos</option>
      </Select>
    </div>
  ),
};

export const Estados: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: '1rem', maxWidth: '360px', minHeight: '280px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label htmlFor="story-select-normal" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Normal
        </label>
        <Select id="story-select-normal" defaultValue="OPCION_1">
          <option value="OPCION_1">Opción 1</option>
          <option value="OPCION_2">Opción 2</option>
          <option value="OPCION_3" disabled>
            Opción 3 (deshabilitada)
          </option>
        </Select>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label htmlFor="story-select-error" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Con error (aria-invalid)
        </label>
        <Select
          id="story-select-error"
          defaultValue=""
          aria-invalid="true"
          aria-describedby="story-select-error-msg"
        >
          <option value="">Selecciona un producto</option>
          <option value="PROD-001">PROD-001 — Aceite vegetal</option>
        </Select>
        <span id="story-select-error-msg" style={{ fontSize: '0.8125rem', color: '#991b1b' }}>
          Debes seleccionar un producto participante.
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
        <label htmlFor="story-select-disabled" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Deshabilitado
        </label>
        <Select id="story-select-disabled" defaultValue="ACTIVA" disabled>
          <option value="ACTIVA">Activa</option>
          <option value="INACTIVA">Inactiva</option>
        </Select>
      </div>
    </div>
  ),
};
