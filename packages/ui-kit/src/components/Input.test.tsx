import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Input } from './Input';

describe('Input', () => {
  it('renderiza con label accesible, reenvía ref nativo y permite escritura por teclado', async () => {
    const user = userEvent.setup();
    const inputRef = createRef<HTMLInputElement>();

    render(
      <div>
        <label htmlFor="promo-code">Código</label>
        <Input id="promo-code" ref={inputRef} placeholder="PROMO10" />
      </div>,
    );

    const input = screen.getByLabelText('Código');
    expect(inputRef.current).toBe(input);

    await user.tab();
    expect(input).toHaveFocus();

    await user.type(input, 'VERANO26');
    expect(input).toHaveValue('VERANO26');
  });

  it('respeta disabled y preserva aria-invalid y tipo date', async () => {
    const user = userEvent.setup();

    render(
      <div>
        <Input aria-label="Deshabilitado" disabled defaultValue="FIJO" />
        <Input aria-label="Inválido" aria-invalid="true" />
        <Input aria-label="Fecha" type="date" defaultValue="2026-12-07" />
      </div>,
    );

    const disabledInput = screen.getByLabelText('Deshabilitado');
    expect(disabledInput).toBeDisabled();
    await user.type(disabledInput, 'OTRO');
    expect(disabledInput).toHaveValue('FIJO');

    const invalidInput = screen.getByLabelText('Inválido');
    expect(invalidInput).toHaveAttribute('aria-invalid', 'true');

    const dateInput = screen.getByLabelText('Fecha');
    expect(dateInput).toHaveAttribute('type', 'date');
    expect(dateInput).toHaveValue('2026-12-07');
  });
});
