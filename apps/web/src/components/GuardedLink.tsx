'use client';

import type { ComponentProps, MouseEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useUnsavedChanges } from './UnsavedChangesContext';

export type GuardedLinkProps = ComponentProps<typeof Link>;

function isModifiedLinkEvent(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
}

function resolveHrefString(href: GuardedLinkProps['href']): string | null {
  if (typeof href === 'string') {
    return href;
  }
  if (!href.pathname) {
    return null;
  }
  const search = href.search ?? '';
  const hash = href.hash ?? '';
  return `${href.pathname}${search}${hash}`;
}

/**
 * Enlace interno que solicita confirmación si existe un borrador con cambios sin guardar.
 * Preserva apertura en otra pestaña (Ctrl/Cmd+click, botón central, target) sin bloquear ni descartar.
 */
export function GuardedLink({ href, onClick, target, ...rest }: GuardedLinkProps) {
  const router = useRouter();
  const { hasUnsavedChanges, isSubmitting, requestDiscardConfirmation } = useUnsavedChanges();

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) {
      return;
    }

    if ((target && target !== '_self') || isModifiedLinkEvent(event)) {
      return;
    }

    if (isSubmitting) {
      event.preventDefault();
      return;
    }

    if (!hasUnsavedChanges) {
      return;
    }

    const targetHref = resolveHrefString(href);
    if (!targetHref) {
      return;
    }

    event.preventDefault();
    requestDiscardConfirmation(() => {
      router.push(targetHref);
    });
  };

  return <Link href={href} target={target} onClick={handleClick} {...rest} />;
}
