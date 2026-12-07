import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Checkbox } from './Checkbox';

describe('Checkbox', () => {
  it('renderiza type="checkbox", reenvía ref nativo y alterna estado con click y espacio', async () => {
    const user = userEvent.setup();
    const checkboxRef = createRef<HTMLInputElement>();

    render(
      <div>
        <Checkbox id="promo-active" ref={checkboxRef} />
        <label htmlFor="promo-active">Promoción activa</label>
      </div>,
    );

    const checkbox = screen.getByRole('checkbox', { name: 'Promoción activa' });
    expect(checkbox).toHaveAttribute('type', 'checkbox');
    expect(checkboxRef.current).toBe(checkbox);
    expect(checkbox).not.toBeChecked();

    await user.click(checkbox);
    expect(checkbox).toBeChecked();

    await user.keyboard(' ');
    expect(checkbox).not.toBeChecked();
  });

  it('respeta disabled y preserva aria-invalid', async () => {
    const user = userEvent.setup();

    render(
      <div>
        <Checkbox aria-label="Deshabilitado" disabled />
        <Checkbox aria-label="Inválido" aria-invalid="true" />
      </div>,
    );

    const disabledCheckbox = screen.getByLabelText('Deshabilitado');
    expect(disabledCheckbox).toBeDisabled();
    await user.click(disabledCheckbox);
    expect(disabledCheckbox).not.toBeChecked();

    const invalidCheckbox = screen.getByLabelText('Inválido');
    expect(invalidCheckbox).toHaveAttribute('aria-invalid', 'true');
  });

  it('detecta usos incorrectos en verificación de tipos', () => {
    // @ts-expect-error type no debe poder sobrescribirse en Checkbox
    const invalidType = <Checkbox type="text" />;
    expect(invalidType).toBeDefined();
  });
});
