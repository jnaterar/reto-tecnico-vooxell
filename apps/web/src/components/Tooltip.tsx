'use client';

import type { ReactNode } from 'react';
import styles from './Tooltip.module.css';

export interface TooltipProps {
  readonly content: string;
  readonly children: ReactNode;
  readonly placement?: 'top' | 'bottom';
  readonly align?: 'start' | 'center' | 'end';
}

const PLACEMENT_CLASSES: Record<NonNullable<TooltipProps['placement']>, string> = {
  top: styles.placementTop ?? '',
  bottom: styles.placementBottom ?? '',
};

const ALIGN_CLASSES: Record<NonNullable<TooltipProps['align']>, string> = {
  start: styles.alignStart ?? '',
  center: styles.alignCenter ?? '',
  end: styles.alignEnd ?? '',
};

export function Tooltip({ content, children, placement = 'top', align = 'center' }: TooltipProps) {
  const tooltipClassName = [styles.tooltip, PLACEMENT_CLASSES[placement], ALIGN_CLASSES[align]]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={styles.wrapper}>
      {children}
      <span role="tooltip" className={tooltipClassName}>
        {content}
      </span>
    </span>
  );
}
