import { getTodayInLima, listCatalogProducts } from '@promotion-console/core/server';
import { GuardedLink } from '../../../components/GuardedLink';
import { PromotionForm } from '../../../features/promotions/PromotionForm';
import { getPromotionRepository } from '../../../server/promotions';
import styles from '../../../features/promotions/PromotionDetailView.module.css';

export const dynamic = 'force-dynamic';

export default async function NewPromotionPage() {
  const todayLima = getTodayInLima();
  let catalogProducts: Awaited<ReturnType<typeof listCatalogProducts>> = [];
  let loadError: string | null = null;

  try {
    catalogProducts = await listCatalogProducts(getPromotionRepository());
  } catch {
    loadError = 'No se pudo cargar el catálogo de productos desde SQL Server.';
  }

  return (
    <div className={styles.page}>
      <nav aria-label="Ruta de navegación" className={styles.breadcrumb}>
        <GuardedLink href="/promotions" className={styles.breadcrumbLink}>
          Promociones
        </GuardedLink>
        <span aria-hidden="true" className={styles.breadcrumbSeparator}>
          ›
        </span>
        <span className={styles.breadcrumbCurrent}>Nueva promoción</span>
      </nav>

      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.title}>Nueva promoción</h1>
          <p className={styles.subtitle}>
            Define el código, categoría, mecánica de descuento y vigencia de negocio.
          </p>
        </div>
      </div>

      {loadError ? (
        <div
          role="alert"
          className={styles.createdBanner}
          style={{ backgroundColor: '#fdecec', borderColor: '#fca5a5', color: '#7f1d1d' }}
        >
          {loadError}
        </div>
      ) : null}

      <PromotionForm mode="create" catalogProducts={catalogProducts} todayLima={todayLima} />
    </div>
  );
}
