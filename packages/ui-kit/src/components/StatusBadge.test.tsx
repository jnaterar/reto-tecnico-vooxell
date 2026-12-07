import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge, type StatusBadgeTone } from './StatusBadge';

describe('StatusBadge', () => {
  it('muestra texto visible sin inyectar role=alert ni aria-live', () => {
    const tones: readonly StatusBadgeTone[] = ['neutral', 'info', 'success', 'warning', 'danger'];

    render(
      <div>
        {tones.map((tone) => (
          <StatusBadge key={tone} tone={tone} data-testid={`badge-${tone}`}>
            Estado {tone}
          </StatusBadge>
        ))}
      </div>,
    );

    for (const tone of tones) {
      const badge = screen.getByTestId(`badge-${tone}`);
      expect(badge).toHaveTextContent(`Estado ${tone}`);
      expect(badge).not.toHaveAttribute('role', 'alert');
      expect(badge).not.toHaveAttribute('aria-live');
    }
  });

  it('soporta monochromeLabel manteniendo el tono en el indicador', () => {
    render(
      <StatusBadge tone="success" monochromeLabel data-testid="badge-mono">
        Vigente
      </StatusBadge>,
    );

    const badge = screen.getByTestId('badge-mono');
    expect(badge).toHaveTextContent('Vigente');
    expect(badge.className).toContain('monochromeLabel');
    expect(badge.className).toContain('success');
  });

  it('detecta tonos no permitidos en verificación de tipos', () => {
    // @ts-expect-error tone fuera de StatusBadgeTone debe fallar typecheck
    const invalidBadge = <StatusBadge tone="purple">Desconocido</StatusBadge>;
    expect(invalidBadge).toBeDefined();
  });
});
