import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CONSOLE_TITLE } from '@promotion-console/core';
import '@promotion-console/ui-kit/styles.css';
import '../styles/globals.css';
import { ConsoleShell } from '../components/ConsoleShell';
import { isApiDocsEnabled } from '../server/api-docs-config';

export const metadata: Metadata = {
  title: CONSOLE_TITLE,
  description: 'Consola interna para mantenimiento de promociones y monitoreo de recálculo.',
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  const apiDocsEnabled = isApiDocsEnabled();

  return (
    <html lang="es">
      <body>
        <ConsoleShell showApiDocs={apiDocsEnabled}>{children}</ConsoleShell>
      </body>
    </html>
  );
}
