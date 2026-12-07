'use client';

import type { HTMLAttributes, ReactElement, ReactNode } from 'react';
import styles from './StatusBadge.module.css';

export type StatusBadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface StatusBadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  readonly tone?: StatusBadgeTone;
  readonly monochromeLabel?: boolean;
  readonly children: ReactNode;
}

const TONE_CLASSES: Record<StatusBadgeTone, string> = {
  neutral: styles.neutral ?? '',
  info: styles.info ?? '',
  success: styles.success ?? '',
  warning: styles.warning ?? '',
  danger: styles.danger ?? '',
};

export function StatusBadge({
  tone = 'neutral',
  monochromeLabel = false,
  className,
  children,
  ...rest
}: StatusBadgeProps): ReactElement {
  const composedClassName = [
    styles.badge,
    TONE_CLASSES[tone],
    monochromeLabel ? styles.monochromeLabel : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span {...rest} className={composedClassName}>
      <span className={styles.indicator} aria-hidden="true" />
      <span className={styles.label}>{children}</span>
    </span>
  );
}
