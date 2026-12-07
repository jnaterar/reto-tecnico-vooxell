'use client';

import type { InputHTMLAttributes, ReactElement, Ref } from 'react';
import styles from './Input.module.css';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  readonly ref?: Ref<HTMLInputElement>;
}

export function Input({ className, ref, ...rest }: InputProps): ReactElement {
  const composedClassName = [styles.input, className].filter(Boolean).join(' ');

  return <input {...rest} ref={ref} className={composedClassName} />;
}
