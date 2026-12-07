'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { CONSOLE_TITLE } from '@promotion-console/core';
import { GuardedLink } from './GuardedLink';
import { UnsavedChangesProvider } from './UnsavedChangesContext';
import styles from './ConsoleShell.module.css';

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly matches: (pathname: string) => boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    href: '/promotions',
    label: 'Promociones',
    matches: (pathname) => pathname.startsWith('/promotions'),
  },
  {
    href: '/recalculations',
    label: 'Recálculo de precios',
    matches: (pathname) => pathname.startsWith('/recalculations'),
  },
];

export interface ConsoleShellProps {
  readonly children: ReactNode;
  readonly showApiDocs?: boolean;
}

export function ConsoleShell({ children, showApiDocs = false }: ConsoleShellProps) {
  const pathname = usePathname() ?? '';

  return (
    <UnsavedChangesProvider>
      <div className={styles.shell}>
        <a href="#main-content" className={styles.skipLink}>
          Ir al contenido principal
        </a>

        <header className={styles.header}>
          <div className={styles.headerInner}>
            <GuardedLink href="/promotions" className={styles.brandLink}>
              <span className={styles.brandTitle}>{CONSOLE_TITLE}</span>
            </GuardedLink>

            <nav className={styles.nav} aria-label="Navegación principal">
              <ul className={styles.navList}>
                {NAV_ITEMS.map((item) => {
                  const isCurrent = item.matches(pathname);
                  return (
                    <li key={item.href}>
                      <GuardedLink
                        href={item.href}
                        className={isCurrent ? styles.navLinkActive : styles.navLink}
                        aria-current={isCurrent ? 'page' : undefined}
                      >
                        {item.label}
                      </GuardedLink>
                    </li>
                  );
                })}
                {showApiDocs ? (
                  <>
                    <li aria-hidden="true" className={styles.navDivider} />
                    <li>
                      <GuardedLink
                        href="/api-docs"
                        className={
                          pathname.startsWith('/api-docs') ? styles.navLinkActive : styles.navLink
                        }
                        aria-current={pathname.startsWith('/api-docs') ? 'page' : undefined}
                      >
                        Documentación API
                      </GuardedLink>
                    </li>
                  </>
                ) : null}
              </ul>
            </nav>
          </div>
        </header>

        <main id="main-content" className={styles.main} tabIndex={-1}>
          {children}
        </main>

        <footer className={styles.footer}>
          <div className={styles.footerInner}>
            <span className={styles.footerBrand}>
              Consola de Promociones
              <span className={styles.footerVersion}>v1.0.0</span>
            </span>
            <div className={styles.footerMeta}>
              <span className={styles.footerAuthor}>Jhonder Natera</span>
              <span className={styles.footerSeparator} aria-hidden="true">
                ·
              </span>
              <span className={styles.footerRole}>Ingeniero de Sistemas</span>
              <span className={styles.footerSeparator} aria-hidden="true">
                ·
              </span>
              <a className={styles.footerEmail} href="mailto:jhonder.natera@gmail.com">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
                <span>jhonder.natera@gmail.com</span>
              </a>
            </div>
          </div>
        </footer>
      </div>
    </UnsavedChangesProvider>
  );
}
