import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Switch } from './Switch';

describe('Switch', () => {
  it('renderiza type="checkbox" con role="switch", reenvía ref nativo y alterna estado con click y espacio', async () => {
    const user = userEvent.setup();
    const switchRef = createRef<HTMLInputElement>();

    render(
      <div>
        <Switch id="promo-active" ref={switchRef} />
        <label htmlFor="promo-active">Promoción activa</label>
      </div>,
    );

    const switchControl = screen.getByRole('switch', { name: 'Promoción activa' });
    expect(switchControl).toHaveAttribute('type', 'checkbox');
    expect(switchControl).toHaveAttribute('role', 'switch');
    expect(switchRef.current).toBe(switchControl);
    expect(switchControl).not.toBeChecked();

    await user.click(switchControl);
    expect(switchControl).toBeChecked();

    await user.keyboard(' ');
    expect(switchControl).not.toBeChecked();
  });

  it('respeta disabled y preserva aria-invalid', async () => {
    const user = userEvent.setup();

    render(
      <div>
        <Switch aria-label="Deshabilitado" disabled />
        <Switch aria-label="Inválido" aria-invalid="true" />
      </div>,
    );

    const disabledSwitch = screen.getByRole('switch', { name: 'Deshabilitado' });
    expect(disabledSwitch).toBeDisabled();
    await user.click(disabledSwitch);
    expect(disabledSwitch).not.toBeChecked();

    const invalidSwitch = screen.getByRole('switch', { name: 'Inválido' });
    expect(invalidSwitch).toHaveAttribute('aria-invalid', 'true');
  });

  it('detecta usos incorrectos en verificación de tipos', () => {
    // @ts-expect-error type no debe poder sobrescribirse en Switch
    const invalidType = <Switch type="text" />;
    expect(invalidType).toBeDefined();

    // @ts-expect-error role no debe poder sobrescribirse en Switch
    const invalidRole = <Switch role="checkbox" />;
    expect(invalidRole).toBeDefined();
  });
});
