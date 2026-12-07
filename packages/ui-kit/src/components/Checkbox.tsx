'use client';

import type { InputHTMLAttributes, ReactElement, Ref } from 'react';
import styles from './Checkbox.module.css';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  readonly ref?: Ref<HTMLInputElement>;
}

export function Checkbox({ className, ref, ...rest }: CheckboxProps): ReactElement {
  const composedClassName = [styles.checkbox, className].filter(Boolean).join(' ');

  return <input {...rest} ref={ref} type="checkbox" className={composedClassName} />;
}
