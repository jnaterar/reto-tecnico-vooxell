import { notFound } from 'next/navigation';
import { SwaggerDocsView } from '../../features/api-docs/SwaggerDocsView';
import { isApiDocsEnabled } from '../../server/api-docs-config';

export const dynamic = 'force-dynamic';

export default function ApiDocsPage() {
  if (!isApiDocsEnabled()) {
    notFound();
  }

  return <SwaggerDocsView />;
}
