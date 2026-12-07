import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from '../components/Button.js';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  EditIcon,
  PlusIcon,
  RefreshIcon,
  SaveIcon,
} from './index.js';

const ALL_ICONS = [
  { name: 'PlusIcon', Component: PlusIcon },
  { name: 'SaveIcon', Component: SaveIcon },
  { name: 'RefreshIcon', Component: RefreshIcon },
  { name: 'ArrowLeftIcon', Component: ArrowLeftIcon },
  { name: 'ArrowRightIcon', Component: ArrowRightIcon },
  { name: 'EditIcon', Component: EditIcon },
] as const;

describe('Iconos SVGR de @promotion-console/ui-kit', () => {
  it.each(ALL_ICONS)(
    'renderiza $name como SVG decorativo, no enfocable y con currentColor',
    ({ Component }) => {
      const { container } = render(<Component />);
      const svg = container.querySelector('svg');

      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.getAttribute('focusable')).toBe('false');
      expect(svg?.getAttribute('stroke')).toBe('currentColor');
      expect(svg?.getAttribute('width')).toBe('16');
      expect(svg?.getAttribute('height')).toBe('16');
      expect(svg?.querySelector('path')).not.toBeNull();
    },
  );

  it('permite personalizar tamaño, clase y título accesible cuando no es decorativo', () => {
    render(<RefreshIcon size={20} className="custom-icon" title="Actualizar" />);
    const icon = screen.getByRole('img', { name: 'Actualizar' });

    expect(icon.getAttribute('width')).toBe('20');
    expect(icon.getAttribute('height')).toBe('20');
    expect(icon.getAttribute('focusable')).toBe('false');
    expect(icon.getAttribute('aria-hidden')).toBeNull();
    expect(icon.classList.contains('custom-icon')).toBe(true);
  });

  it('mantiene nombre accesible del botón cuando se usa como icono decorativo junto a texto', () => {
    render(
      <Button type="button">
        <PlusIcon />
        <span>Nueva promoción</span>
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Nueva promoción' });
    const svg = button.querySelector('svg');

    expect(button).toBeInTheDocument();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');
  });
});
