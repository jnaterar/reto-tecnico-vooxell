'use client';

import type { InputHTMLAttributes, ReactElement, Ref } from 'react';
import styles from './Switch.module.css';

export interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role'> {
  readonly ref?: Ref<HTMLInputElement>;
}

export function Switch({ className, ref, ...rest }: SwitchProps): ReactElement {
  const composedClassName = [styles.switch, className].filter(Boolean).join(' ');

  return <input {...rest} ref={ref} type="checkbox" role="switch" className={composedClassName} />;
}
