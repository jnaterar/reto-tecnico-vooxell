import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Select } from './Select';

describe('Select', () => {
  it('abre el desplegable, permite seleccionar por clic y reenvía ref al disparador', async () => {
    const user = userEvent.setup();
    const selectRef = createRef<HTMLButtonElement>();
    const handleChange = vi.fn();

    render(
      <div>
        <label htmlFor="category-select">Categoría</label>
        <Select
          id="category-select"
          name="category"
          ref={selectRef}
          defaultValue=""
          onChange={handleChange}
        >
          <option value="">Todas</option>
          <option value="ABARROTES">Abarrotes</option>
          <option value="BEBIDAS">Bebidas</option>
        </Select>
      </div>,
    );

    const trigger = screen.getByRole('combobox', { name: 'Categoría' });
    expect(selectRef.current).toBe(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveTextContent('Todas');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: 'Bebidas' }));
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveTextContent('Bebidas');
    expect(selectRef.current?.value).toBe('BEBIDAS');
    expect(handleChange).toHaveBeenCalledTimes(1);
    expect(handleChange).toHaveBeenCalledWith({
      target: { name: 'category', value: 'BEBIDAS' },
      currentTarget: { name: 'category', value: 'BEBIDAS' },
    });
  });

  it('soporta navegación por teclado y cierre con Escape', async () => {
    const user = userEvent.setup();
    const handleChange = vi.fn();

    render(
      <div>
        <label htmlFor="kb-select">Tipo</label>
        <Select id="kb-select" name="type" defaultValue="PORCENTAJE" onChange={handleChange}>
          <option value="PORCENTAJE">Porcentaje</option>
          <option value="MONTO_FIJO" disabled>
            Monto fijo
          </option>
          <option value="DOS_POR_UNO">2x1</option>
        </Select>
      </div>,
    );

    const trigger = screen.getByRole('combobox', { name: 'Tipo' });
    await user.tab();
    expect(trigger).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    // Escape cierra sin cambiar valor y devuelve el foco al disparador.
    await user.keyboard('{Escape}');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveTextContent('Porcentaje');
    expect(handleChange).not.toHaveBeenCalled();

    // Abrir con Enter, saltar opción deshabilitada con ArrowDown y seleccionar con Enter.
    await user.keyboard('{Enter}');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveTextContent('2x1');
    expect(trigger).toHaveFocus();
    expect(handleChange).toHaveBeenCalledWith({
      target: { name: 'type', value: 'DOS_POR_UNO' },
      currentTarget: { name: 'type', value: 'DOS_POR_UNO' },
    });
  });

  it('respeta disabled, aria-invalid y marca el icono como decorativo', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <div>
        <Select aria-label="Deshabilitado" disabled defaultValue="A">
          <option value="A">Opción A</option>
        </Select>
        <Select aria-label="Inválido" aria-invalid="true" defaultValue="">
          <option value="">Selecciona</option>
        </Select>
      </div>,
    );

    const disabledTrigger = screen.getByRole('combobox', { name: 'Deshabilitado' });
    expect(disabledTrigger).toBeDisabled();
    await user.click(disabledTrigger);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    expect(screen.getByRole('combobox', { name: 'Inválido' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );

    const icons = container.querySelectorAll('svg');
    expect(icons.length).toBe(2);
    for (const icon of icons) {
      expect(icon).toHaveAttribute('aria-hidden', 'true');
    }
  });
});
