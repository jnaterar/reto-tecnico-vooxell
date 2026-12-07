'use client';

import type { ButtonHTMLAttributes, MouseEventHandler, ReactElement, ReactNode } from 'react';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  readonly variant?: ButtonVariant;
  readonly loading?: boolean;
  readonly loadingText?: string;
  readonly type?: 'button' | 'submit' | 'reset';
  readonly children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: styles.primary ?? '',
  secondary: styles.secondary ?? '',
};

export function Button({
  variant = 'primary',
  loading = false,
  loadingText = 'Procesando...',
  disabled = false,
  type = 'button',
  className,
  onClick,
  children,
  ...rest
}: ButtonProps): ReactElement {
  const isDisabled = disabled || loading;
  const composedClassName = [styles.button, VARIANT_CLASSES[variant], className]
    .filter(Boolean)
    .join(' ');

  const handleClick: MouseEventHandler<HTMLButtonElement> = (event) => {
    if (isDisabled) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      {...rest}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      onClick={handleClick}
      className={composedClassName}
    >
      {loading ? loadingText : children}
    </button>
  );
}
