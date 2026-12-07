'use client';

import { useState } from 'react';
import type {
  CatalogProductDto,
  PaginatedResult,
  PromotionDto,
  PromotionHistoryEntryDto,
} from '@promotion-console/core/contracts';
import { StatusBadge } from '@promotion-console/ui-kit';
import { GuardedLink } from '../../components/GuardedLink';
import {
  PROMOTION_VALIDITY_LABELS,
  PROMOTION_VALIDITY_TONES,
  formatCleanDateTimeLima,
} from '../../lib/formatters';
import { PromotionForm } from './PromotionForm';
import { PromotionHistorySection } from './PromotionHistorySection';
import styles from './PromotionDetailView.module.css';

export interface PromotionDetailViewProps {
  readonly promotion: PromotionDto;
  readonly catalogProducts: readonly CatalogProductDto[];
  readonly initialHistory: PaginatedResult<PromotionHistoryEntryDto> | null;
  readonly historyError: string | null;
  readonly wasJustCreated: boolean;
}

export function PromotionDetailView({
  promotion: initialPromotion,
  catalogProducts,
  initialHistory,
  historyError,
  wasJustCreated,
}: PromotionDetailViewProps) {
  const [promotion, setPromotion] = useState<PromotionDto>(initialPromotion);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  return (
    <div className={styles.page}>
      <nav aria-label="Ruta de navegación" className={styles.breadcrumb}>
        <GuardedLink href="/promotions" className={styles.breadcrumbLink}>
          Promociones
        </GuardedLink>
        <span aria-hidden="true" className={styles.breadcrumbSeparator}>
          ›
        </span>
        <span className={styles.breadcrumbCurrent}>{promotion.code}</span>
      </nav>

      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.title}>{promotion.name}</h1>
          <p className={styles.subtitle}>
            Última actualización: {formatCleanDateTimeLima(promotion.updatedAt)} · por{' '}
            {promotion.updatedBy}
          </p>
        </div>

        <div className={styles.badges}>
          <StatusBadge tone={promotion.isActive ? 'success' : 'neutral'}>
            {promotion.isActive ? 'Activa' : 'Inactiva'}
          </StatusBadge>
          <StatusBadge tone={PROMOTION_VALIDITY_TONES[promotion.validityStatus]} monochromeLabel>
            {PROMOTION_VALIDITY_LABELS[promotion.validityStatus]}
          </StatusBadge>
        </div>
      </div>

      {wasJustCreated ? (
        <div role="status" aria-live="polite" className={styles.createdBanner}>
          Promoción creada correctamente y auditada en el historial.
        </div>
      ) : null}

      <PromotionForm
        mode="edit"
        catalogProducts={catalogProducts}
        initialPromotion={promotion}
        onSaved={(updated) => {
          setPromotion(updated);
          setHistoryRefreshKey((prev) => prev + 1);
        }}
        onConflict={() => {
          setHistoryRefreshKey((prev) => prev + 1);
        }}
      />

      <PromotionHistorySection
        key={`${promotion.id}-${historyRefreshKey}`}
        promotionId={promotion.id}
        initialHistory={historyRefreshKey === 0 ? initialHistory : null}
        initialError={historyRefreshKey === 0 ? historyError : null}
      />
    </div>
  );
}
