import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DatePicker } from './DatePicker';

describe('DatePicker', () => {
  it('muestra DD-MM-YYYY, abre el calendario y emite YYYY-MM-DD al seleccionar un día', async () => {
    const user = userEvent.setup();
    const pickerRef = createRef<HTMLButtonElement>();
    const handleChange = vi.fn();

    render(
      <div>
        <label htmlFor="valid-from">Vigente desde</label>
        <DatePicker
          id="valid-from"
          name="validFrom"
          ref={pickerRef}
          defaultValue="2026-12-07"
          onChange={handleChange}
        />
      </div>,
    );

    const trigger = screen.getByRole('button', { name: 'Vigente desde' });
    expect(pickerRef.current).toBe(trigger);
    expect(trigger).toHaveTextContent('07-12-2026');
    expect(pickerRef.current?.value).toBe('2026-12-07');

    await user.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Selector de fecha' })).toBeInTheDocument();
    expect(screen.getByText('Diciembre 2026')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '15 de Diciembre de 2026' }));
    expect(screen.queryByRole('dialog', { name: 'Selector de fecha' })).not.toBeInTheDocument();
    expect(trigger).toHaveTextContent('15-12-2026');
    expect(pickerRef.current?.value).toBe('2026-12-15');
    expect(handleChange).toHaveBeenCalledWith({
      target: { name: 'validFrom', value: '2026-12-15' },
      currentTarget: { name: 'validFrom', value: '2026-12-15' },
    });
  });

  it('permite cambiar de mes, seleccionar Hoy y cerrar con Escape', async () => {
    const user = userEvent.setup();
    const handleChange = vi.fn();

    render(
      <div>
        <label htmlFor="valid-to">Vigente hasta</label>
        <DatePicker
          id="valid-to"
          name="validTo"
          defaultValue="2026-12-10"
          onChange={handleChange}
        />
      </div>,
    );

    const trigger = screen.getByRole('button', { name: 'Vigente hasta' });
    await user.tab();
    expect(trigger).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(screen.getByText('Diciembre 2026')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(screen.getByText('Enero 2027')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Selector de fecha' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(handleChange).not.toHaveBeenCalled();

    await user.keyboard('{ArrowDown}');
    await user.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(handleChange).toHaveBeenCalledTimes(1);
    const emittedValue = handleChange.mock.calls[0]?.[0]?.target?.value;
    expect(emittedValue).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('respeta placeholder, disabled y aria-invalid', async () => {
    const user = userEvent.setup();

    render(
      <div>
        <DatePicker aria-label="Vacío" placeholder="Elige fecha" />
        <DatePicker aria-label="Deshabilitado" disabled defaultValue="2026-12-01" />
        <DatePicker aria-label="Inválido" aria-invalid="true" />
      </div>,
    );

    expect(screen.getByRole('button', { name: 'Vacío' })).toHaveTextContent('Elige fecha');

    const disabledBtn = screen.getByRole('button', { name: 'Deshabilitado' });
    expect(disabledBtn).toBeDisabled();
    await user.click(disabledBtn);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Inválido' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });
});
