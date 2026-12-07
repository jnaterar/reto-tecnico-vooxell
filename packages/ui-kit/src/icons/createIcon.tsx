'use client';

import type { ComponentType, ReactElement, SVGProps } from 'react';
import styles from './IconBase.module.css';

export interface IconProps extends SVGProps<SVGSVGElement> {
  /** Tamaño en píxeles o unidad CSS aplicada a width y height. */
  readonly size?: number | string;
  /** Título accesible opcional; si se omite, el icono es decorativo (`aria-hidden="true"`). */
  readonly title?: string;
}

/**
 * Envuelve un componente SVG transformado por SVGR para garantizar
 * atributos de accesibilidad consistentes y soporte de `currentColor`.
 */
export function createIcon(
  SvgComponent: ComponentType<SVGProps<SVGSVGElement>>,
  displayName: string,
): (props: IconProps) => ReactElement {
  function Icon({
    size = 16,
    title,
    className,
    'aria-hidden': ariaHidden,
    focusable,
    ...rest
  }: IconProps): ReactElement {
    const isDecorative = title === undefined && rest['aria-label'] === undefined;
    const composedClassName = [styles.icon, className].filter(Boolean).join(' ');

    return (
      <SvgComponent
        {...rest}
        width={size}
        height={size}
        className={composedClassName}
        aria-hidden={ariaHidden ?? (isDecorative ? true : undefined)}
        aria-label={rest['aria-label'] ?? title}
        role={rest.role ?? (isDecorative ? undefined : 'img')}
        focusable={focusable ?? false}
      />
    );
  }

  Icon.displayName = displayName;
  return Icon;
}
