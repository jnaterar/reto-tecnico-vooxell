import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';

describe('Button', () => {
  it('usa type="button" por defecto y responde a click y teclado', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(<Button onClick={handleClick}>Guardar cambios</Button>);

    const button = screen.getByRole('button', { name: 'Guardar cambios' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toBeEnabled();

    await user.click(button);
    expect(handleClick).toHaveBeenCalledTimes(1);

    button.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(handleClick).toHaveBeenCalledTimes(3);
  });

  it('no dispara eventos cuando disabled es true', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(
      <Button disabled onClick={handleClick}>
        Eliminar
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Eliminar' });
    expect(button).toBeDisabled();

    await user.click(button);
    fireEvent.click(button);
    expect(handleClick).not.toHaveBeenCalled();
  });

  it('expone aria-busy, texto comprensible y bloquea interacción cuando loading es true', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(
      <Button loading onClick={handleClick}>
        Enviar
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Procesando...' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    await user.click(button);
    fireEvent.click(button);
    expect(handleClick).not.toHaveBeenCalled();
  });

  it('detecta usos incorrectos en verificación de tipos', () => {
    // @ts-expect-error variant inválido debe fallar typecheck
    const invalidVariant = <Button variant="ghost">Inválido</Button>;
    // @ts-expect-error type inválido debe fallar typecheck
    const invalidType = <Button type="menu">Inválido</Button>;

    expect(invalidVariant).toBeDefined();
    expect(invalidType).toBeDefined();
  });
});
