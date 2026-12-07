'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch, type FieldErrors } from 'react-hook-form';
import {
  PROMOTION_CATEGORIES,
  PROMOTION_TYPES,
  type CatalogProductDto,
  type PromotionDto,
  type PromotionType,
} from '@promotion-console/core/contracts';
import {
  ArrowLeftIcon,
  Button,
  DatePicker,
  InfoIcon,
  Input,
  PlusIcon,
  SaveIcon,
  Select,
  StatusBadge,
  Switch,
} from '@promotion-console/ui-kit';
import { GuardedLink } from '../../components/GuardedLink';
import { useUnsavedChanges } from '../../components/UnsavedChangesContext';
import { ApiClientError, apiRequest } from '../../lib/api-client';
import {
  PROMOTION_CATEGORY_LABELS,
  PROMOTION_TYPE_LABELS,
  formatBusinessDate,
  formatDateTimeLima,
  formatPenAmount,
  formatPromotionParametersSummary,
} from '../../lib/formatters';
import {
  buildCreatePromotionPayload,
  buildUpdatePromotionPayload,
  getDefaultCreateFormValues,
  promotionDtoToFormValues,
  promotionFormSchema,
  type PromotionFormValues,
} from './promotion-form-schema';
import styles from './PromotionForm.module.css';

interface ConflictBannerState {
  readonly message: string;
  readonly serverPromotion: PromotionDto | null;
  readonly isLoadingCurrent: boolean;
  readonly loadError: string | null;
}

export interface PromotionFormProps {
  readonly mode: 'create' | 'edit';
  readonly catalogProducts: readonly CatalogProductDto[];
  readonly initialPromotion?: PromotionDto;
  readonly todayLima?: string;
  readonly onSaved?: (updated: PromotionDto) => void;
  readonly onConflict?: () => void;
}

const ORDERED_FIELD_NAMES: readonly (keyof PromotionFormValues)[] = [
  'code',
  'name',
  'category',
  'productCode',
  'type',
  'percentage',
  'capAmount',
  'amount',
  'minimumPurchase',
  'twoForOneProductCode',
  'price',
  'validFrom',
  'validTo',
];

export function PromotionForm({
  mode,
  catalogProducts,
  initialPromotion,
  todayLima = '2026-01-01',
  onSaved,
  onConflict,
}: PromotionFormProps) {
  const router = useRouter();
  const { setDraftState, requestDiscardConfirmation } = useUnsavedChanges();
  const [expectedVersion, setExpectedVersion] = useState<string>(initialPromotion?.version ?? '');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<ConflictBannerState | null>(null);

  const defaultValues: PromotionFormValues =
    mode === 'edit' && initialPromotion
      ? promotionDtoToFormValues(initialPromotion)
      : getDefaultCreateFormValues(todayLima);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<PromotionFormValues>({
    resolver: zodResolver(promotionFormSchema),
    defaultValues,
    shouldFocusError: true,
  });

  const currentType = useWatch({ control, name: 'type' });

  useEffect(() => {
    setDraftState({ isDirty, isSubmitting });
  }, [isDirty, isSubmitting, setDraftState]);

  useEffect(() => {
    return () => {
      setDraftState({ isDirty: false, isSubmitting: false });
    };
  }, [setDraftState]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (isDirty) {
        event.preventDefault();
      }
    };
    globalThis.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      globalThis.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isDirty]);

  const handleTypeChange = (nextType: PromotionType) => {
    setValue('type', nextType, { shouldDirty: true, shouldValidate: false });
    // Limpiar parámetros de la mecánica anterior para evitar residuos ocultos.
    setValue('percentage', '', { shouldDirty: true, shouldValidate: false });
    setValue('capAmount', '', { shouldDirty: true, shouldValidate: false });
    setValue('amount', '', { shouldDirty: true, shouldValidate: false });
    setValue('minimumPurchase', nextType === 'MONTO_FIJO' ? '0.00' : '', {
      shouldDirty: true,
      shouldValidate: false,
    });
    setValue('twoForOneProductCode', '', { shouldDirty: true, shouldValidate: false });
    setValue('price', '', { shouldDirty: true, shouldValidate: false });
    if (nextType === 'DOS_POR_UNO') {
      setValue('productCode', '', { shouldDirty: true, shouldValidate: false });
    }
  };

  const handleInvalidSubmit = (fieldErrors: FieldErrors<PromotionFormValues>) => {
    const firstField = ORDERED_FIELD_NAMES.find((name) => Boolean(fieldErrors[name]));
    if (firstField) {
      setFocus(firstField);
    }
  };

  const onValidSubmit = async (values: PromotionFormValues) => {
    setSubmitError(null);
    setSuccessMessage(null);
    setConflictState(null);

    try {
      if (mode === 'create') {
        const payload = buildCreatePromotionPayload(values);
        const created = await apiRequest<PromotionDto>('/api/promotions', {
          method: 'POST',
          body: payload,
        });
        reset(promotionDtoToFormValues(created));
        setDraftState({ isDirty: false, isSubmitting: false });
        router.push(`/promotions/${created.id}?created=1`);
        router.refresh();
        return;
      }

      if (!initialPromotion) {
        return;
      }

      const payload = buildUpdatePromotionPayload(values, expectedVersion);
      const updated = await apiRequest<PromotionDto>(`/api/promotions/${initialPromotion.id}`, {
        method: 'PUT',
        body: payload,
      });

      setExpectedVersion(updated.version);
      reset(promotionDtoToFormValues(updated));
      setSuccessMessage('Promoción actualizada correctamente y registrada en el historial.');
      onSaved?.(updated);
      router.refresh();
    } catch (error: unknown) {
      if (error instanceof ApiClientError) {
        if (error.status === 409 && error.code === 'VERSION_CONFLICT') {
          setConflictState({
            message: error.message,
            serverPromotion: null,
            isLoadingCurrent: false,
            loadError: null,
          });
          onConflict?.();
          return;
        }

        if (error.status === 409 && error.code === 'DUPLICATE_CODE') {
          setError('code', { message: error.message });
          setFocus('code');
          setSubmitError(error.message);
          return;
        }

        if (error.details && error.details.length > 0) {
          for (const detail of error.details) {
            if (detail.field === 'code' || detail.field === 'name' || detail.field === 'validTo') {
              setError(detail.field, { message: detail.message });
            }
          }
        }

        setSubmitError(error.message);
        return;
      }

      setSubmitError('Ocurrió un error inesperado al guardar la promoción.');
    }
  };

  const handleFetchCurrentVersion = async () => {
    if (!initialPromotion) {
      return;
    }
    setConflictState((prev) =>
      prev ? { ...prev, isLoadingCurrent: true, loadError: null } : null,
    );
    try {
      const fresh = await apiRequest<PromotionDto>(`/api/promotions/${initialPromotion.id}`);
      setConflictState((prev) =>
        prev ? { ...prev, isLoadingCurrent: false, serverPromotion: fresh } : null,
      );
    } catch (error: unknown) {
      const msg =
        error instanceof ApiClientError
          ? error.message
          : 'No se pudo consultar la versión actual en el servidor.';
      setConflictState((prev) =>
        prev ? { ...prev, isLoadingCurrent: false, loadError: msg } : null,
      );
    }
  };

  const handleApplyServerVersion = () => {
    const fresh = conflictState?.serverPromotion;
    if (!fresh) {
      return;
    }
    setExpectedVersion(fresh.version);
    reset(promotionDtoToFormValues(fresh));
    setConflictState(null);
    setSubmitError(null);
    setSuccessMessage('Se cargó la versión actual del servidor. Ya puedes revisar o editar.');
    onSaved?.(fresh);
  };

  const handleRequestApplyServerVersion = () => {
    if (isSubmitting) {
      return;
    }
    if (!isDirty) {
      handleApplyServerVersion();
      return;
    }
    requestDiscardConfirmation(handleApplyServerVersion);
  };

  return (
    <div className={styles.formWrapper}>
      {conflictState ? (
        <section role="alert" aria-labelledby="conflict-title" className={styles.conflictBanner}>
          <h2 id="conflict-title" className={styles.conflictTitle}>
            Conflicto de edición detectado (HTTP 409)
          </h2>
          <p className={styles.conflictText}>
            {conflictState.message} Tu borrador se conserva intacto para que no pierdas cambios.
            Puedes revisar la versión actual del servidor antes de decidir cómo continuar.
          </p>

          {conflictState.loadError ? (
            <p className={styles.fieldError}>{conflictState.loadError}</p>
          ) : null}

          {conflictState.serverPromotion ? (
            <div className={styles.serverSnapshot}>
              <h3 className={styles.snapshotHeading}>Versión actual en servidor</h3>
              <dl className={styles.snapshotGrid}>
                <div>
                  <dt>Nombre</dt>
                  <dd>{conflictState.serverPromotion.name}</dd>
                </div>
                <div>
                  <dt>Mecánica</dt>
                  <dd>
                    {PROMOTION_TYPE_LABELS[conflictState.serverPromotion.type]} ·{' '}
                    {formatPromotionParametersSummary(conflictState.serverPromotion.parameters)}
                  </dd>
                </div>
                <div>
                  <dt>Vigencia</dt>
                  <dd>
                    {formatBusinessDate(conflictState.serverPromotion.validFrom)} –{' '}
                    {formatBusinessDate(conflictState.serverPromotion.validTo)}
                  </dd>
                </div>
                <div>
                  <dt>Estado</dt>
                  <dd>{conflictState.serverPromotion.isActive ? 'Activa' : 'Inactiva'}</dd>
                </div>
                <div>
                  <dt>Actualizado por</dt>
                  <dd>
                    {conflictState.serverPromotion.updatedBy} el{' '}
                    {formatDateTimeLima(conflictState.serverPromotion.updatedAt)}
                  </dd>
                </div>
                <div>
                  <dt>Versión</dt>
                  <dd>
                    <code>{conflictState.serverPromotion.version}</code>
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}

          <div className={styles.conflictActions}>
            {!conflictState.serverPromotion ? (
              <Button
                type="button"
                variant="primary"
                loading={conflictState.isLoadingCurrent}
                disabled={conflictState.isLoadingCurrent || isSubmitting}
                onClick={handleFetchCurrentVersion}
              >
                Revisar versión actual
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                disabled={isSubmitting}
                onClick={handleRequestApplyServerVersion}
              >
                Cargar versión actual en el formulario
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              disabled={isSubmitting}
              onClick={() => setConflictState(null)}
            >
              Conservar mi borrador
            </Button>
            <GuardedLink href="/promotions" className={styles.cancelLink}>
              Cancelar y volver al listado
            </GuardedLink>
          </div>
        </section>
      ) : null}

      {submitError && !conflictState ? (
        <div role="alert" className={styles.errorBanner}>
          {submitError}
        </div>
      ) : null}

      {successMessage ? (
        <div role="status" aria-live="polite" className={styles.successBanner}>
          {successMessage}
        </div>
      ) : null}

      <form
        className={styles.formCard}
        noValidate
        onSubmit={handleSubmit(onValidSubmit, handleInvalidSubmit)}
      >
        <div className={styles.sectionGrid}>
          <div className={styles.field}>
            <label htmlFor="promo-code" className={styles.label}>
              Código <span aria-hidden="true">*</span>
            </label>
            <Input
              id="promo-code"
              type="text"
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.code)}
              aria-describedby={
                errors.code ? 'promo-code-help promo-code-error' : 'promo-code-help'
              }
              {...register('code')}
            />
            <p id="promo-code-help" className={styles.helpText}>
              Máx. 40 caracteres; se normaliza a mayúsculas.
            </p>
            {errors.code ? (
              <p id="promo-code-error" className={styles.fieldError}>
                {errors.code.message}
              </p>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="promo-name" className={styles.label}>
              Nombre <span aria-hidden="true">*</span>
            </label>
            <Input
              id="promo-name"
              type="text"
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={
                errors.name ? 'promo-name-help promo-name-error' : 'promo-name-help'
              }
              {...register('name')}
            />
            <p id="promo-name-help" className={styles.helpText}>
              Descripción comercial visible en consola (máx. 120 caracteres).
            </p>
            {errors.name ? (
              <p id="promo-name-error" className={styles.fieldError}>
                {errors.name.message}
              </p>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="promo-category" className={styles.label}>
              Categoría <span aria-hidden="true">*</span>
            </label>
            <Select
              id="promo-category"
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.category)}
              aria-describedby={errors.category ? 'promo-category-error' : undefined}
              {...register('category')}
            >
              {PROMOTION_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {PROMOTION_CATEGORY_LABELS[category]}
                </option>
              ))}
            </Select>
            {errors.category ? (
              <p id="promo-category-error" className={styles.fieldError}>
                {errors.category.message}
              </p>
            ) : null}
          </div>

          {currentType !== 'DOS_POR_UNO' ? (
            <div className={styles.field}>
              <label htmlFor="promo-product" className={styles.label}>
                Producto objetivo (opcional)
              </label>
              <Select
                id="promo-product"
                disabled={isSubmitting}
                aria-invalid={Boolean(errors.productCode)}
                aria-describedby="promo-product-help"
                {...register('productCode')}
              >
                <option value="">Toda la categoría</option>
                {catalogProducts.map((product) => (
                  <option key={product.code} value={product.code}>
                    {product.code} — {product.name} ({formatPenAmount(product.referencePrice)})
                  </option>
                ))}
              </Select>
              <p id="promo-product-help" className={styles.helpText}>
                Opcional; déjalo vacío para aplicar a toda la categoría.
              </p>
            </div>
          ) : null}
        </div>

        <div className={styles.benefitSection}>
          <h2 id="benefit-rule-heading" className={styles.benefitHeading}>
            Regla y cálculo del beneficio
          </h2>

          <fieldset className={styles.fieldset} aria-labelledby="benefit-rule-heading">
            <div className={styles.sectionGrid}>
              <div className={styles.field}>
                <label htmlFor="promo-type" className={styles.label}>
                  Tipo de promoción <span aria-hidden="true">*</span>
                </label>
                <Select
                  id="promo-type"
                  disabled={isSubmitting}
                  aria-invalid={Boolean(errors.type)}
                  aria-describedby="promo-type-help"
                  value={currentType}
                  onChange={(event) => handleTypeChange(event.target.value as PromotionType)}
                >
                  {PROMOTION_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {PROMOTION_TYPE_LABELS[type]}
                    </option>
                  ))}
                </Select>
                <p id="promo-type-help" className={styles.helpText}>
                  Al cambiar de mecánica se limpian los parámetros anteriores.
                </p>
              </div>

              {currentType === 'PORCENTAJE' ? (
                <>
                  <div className={styles.field}>
                    <label htmlFor="promo-percentage" className={styles.label}>
                      Porcentaje (%) <span aria-hidden="true">*</span>
                    </label>
                    <Input
                      id="promo-percentage"
                      type="text"
                      inputMode="decimal"
                      placeholder="15.00"
                      disabled={isSubmitting}
                      aria-invalid={Boolean(errors.percentage)}
                      aria-describedby={
                        errors.percentage
                          ? 'promo-percentage-help promo-percentage-error'
                          : 'promo-percentage-help'
                      }
                      {...register('percentage')}
                    />
                    <p id="promo-percentage-help" className={styles.helpText}>
                      Valor entre 1.00 y 90.00 (hasta 2 decimales).
                    </p>
                    {errors.percentage ? (
                      <p id="promo-percentage-error" className={styles.fieldError}>
                        {errors.percentage.message}
                      </p>
                    ) : null}
                  </div>

                  <div className={styles.field}>
                    <label htmlFor="promo-cap" className={styles.label}>
                      Tope máximo en PEN (opcional)
                    </label>
                    <Input
                      id="promo-cap"
                      type="text"
                      inputMode="decimal"
                      placeholder="50.00"
                      disabled={isSubmitting}
                      aria-invalid={Boolean(errors.capAmount)}
                      aria-describedby={
                        errors.capAmount ? 'promo-cap-help promo-cap-error' : 'promo-cap-help'
                      }
                      {...register('capAmount')}
                    />
                    <p id="promo-cap-help" className={styles.helpText}>
                      Opcional; tope máximo de descuento en soles (S/).
                    </p>
                    {errors.capAmount ? (
                      <p id="promo-cap-error" className={styles.fieldError}>
                        {errors.capAmount.message}
                      </p>
                    ) : null}
                  </div>
                </>
              ) : null}

              {currentType === 'MONTO_FIJO' ? (
                <>
                  <div className={styles.field}>
                    <label htmlFor="promo-amount" className={styles.label}>
                      Monto de descuento (PEN) <span aria-hidden="true">*</span>
                    </label>
                    <Input
                      id="promo-amount"
                      type="text"
                      inputMode="decimal"
                      placeholder="20.00"
                      disabled={isSubmitting}
                      aria-invalid={Boolean(errors.amount)}
                      aria-describedby={
                        errors.amount ? 'promo-amount-help promo-amount-error' : 'promo-amount-help'
                      }
                      {...register('amount')}
                    />
                    <p id="promo-amount-help" className={styles.helpText}>
                      Importe fijo en soles mayor que 0 (hasta 2 decimales).
                    </p>
                    {errors.amount ? (
                      <p id="promo-amount-error" className={styles.fieldError}>
                        {errors.amount.message}
                      </p>
                    ) : null}
                  </div>

                  <div className={styles.field}>
                    <label htmlFor="promo-min-purchase" className={styles.label}>
                      Compra mínima (PEN) <span aria-hidden="true">*</span>
                    </label>
                    <Input
                      id="promo-min-purchase"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      disabled={isSubmitting}
                      aria-invalid={Boolean(errors.minimumPurchase)}
                      aria-describedby={
                        errors.minimumPurchase ? 'promo-min-help promo-min-error' : 'promo-min-help'
                      }
                      {...register('minimumPurchase')}
                    />
                    <p id="promo-min-help" className={styles.helpText}>
                      Importe mínimo de compra en soles (0.00 o mayor).
                    </p>
                    {errors.minimumPurchase ? (
                      <p id="promo-min-error" className={styles.fieldError}>
                        {errors.minimumPurchase.message}
                      </p>
                    ) : null}
                  </div>
                </>
              ) : null}

              {currentType === 'DOS_POR_UNO' ? (
                <div className={styles.field}>
                  <label htmlFor="promo-2x1-product" className={styles.label}>
                    Producto participante 2x1 <span aria-hidden="true">*</span>
                  </label>
                  <Select
                    id="promo-2x1-product"
                    disabled={isSubmitting}
                    aria-invalid={Boolean(errors.twoForOneProductCode)}
                    aria-describedby={
                      errors.twoForOneProductCode
                        ? 'promo-2x1-help promo-2x1-error'
                        : 'promo-2x1-help'
                    }
                    {...register('twoForOneProductCode', {
                      onChange: (event) => {
                        setValue('productCode', String(event.target.value), { shouldDirty: true });
                      },
                    })}
                  >
                    <option value="">Selecciona un producto del catálogo</option>
                    {catalogProducts.map((product) => (
                      <option key={product.code} value={product.code}>
                        {product.code} — {product.name} ({formatPenAmount(product.referencePrice)})
                      </option>
                    ))}
                  </Select>
                  <p id="promo-2x1-help" className={styles.helpText}>
                    Producto del catálogo al que aplica la promoción 2x1.
                  </p>
                  {errors.twoForOneProductCode ? (
                    <p id="promo-2x1-error" className={styles.fieldError}>
                      {errors.twoForOneProductCode.message}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {currentType === 'PRECIO_ESPECIAL' ? (
                <div className={styles.field}>
                  <label htmlFor="promo-special-price" className={styles.label}>
                    Precio especial (PEN) <span aria-hidden="true">*</span>
                  </label>
                  <Input
                    id="promo-special-price"
                    type="text"
                    inputMode="decimal"
                    placeholder="9.90"
                    disabled={isSubmitting}
                    aria-invalid={Boolean(errors.price)}
                    aria-describedby={
                      errors.price ? 'promo-price-help promo-price-error' : 'promo-price-help'
                    }
                    {...register('price')}
                  />
                  <p id="promo-price-help" className={styles.helpText}>
                    Precio promocional fijo en soles mayor que 0.
                  </p>
                  {errors.price ? (
                    <p id="promo-price-error" className={styles.fieldError}>
                      {errors.price.message}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </fieldset>
        </div>

        <div className={styles.sectionGrid}>
          <div className={styles.field}>
            <label htmlFor="promo-valid-from" className={styles.label}>
              Vigente desde <span aria-hidden="true">*</span>
            </label>
            <DatePicker
              id="promo-valid-from"
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.validFrom)}
              aria-describedby={
                errors.validFrom ? 'promo-from-help promo-from-error' : 'promo-from-help'
              }
              {...register('validFrom')}
            />
            <p id="promo-from-help" className={styles.helpText}>
              Fecha de inicio inclusiva.
            </p>
            {errors.validFrom ? (
              <p id="promo-from-error" className={styles.fieldError}>
                {errors.validFrom.message}
              </p>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="promo-valid-to" className={styles.label}>
              Vigente hasta <span aria-hidden="true">*</span>
            </label>
            <DatePicker
              id="promo-valid-to"
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.validTo)}
              aria-describedby={errors.validTo ? 'promo-to-help promo-to-error' : 'promo-to-help'}
              {...register('validTo')}
            />
            <p id="promo-to-help" className={styles.helpText}>
              Fecha de fin inclusiva (igual o posterior al inicio).
            </p>
            {errors.validTo ? (
              <p id="promo-to-error" className={styles.fieldError}>
                {errors.validTo.message}
              </p>
            ) : null}
          </div>
        </div>

        <div className={styles.checkboxRow}>
          <Switch id="promo-active" disabled={isSubmitting} {...register('isActive')} />
          <div>
            <label htmlFor="promo-active" className={styles.checkboxLabel}>
              Promoción activa
            </label>
            <p className={styles.helpText}>
              El estado activo es independiente de si la vigencia actual es futura, vigente o
              vencida.
            </p>
          </div>
        </div>

        <div className={styles.formActions}>
          {mode === 'edit' && expectedVersion ? (
            <div className={styles.versionBadge}>
              <span>Versión:</span>
              <StatusBadge tone="neutral">{expectedVersion}</StatusBadge>
              <div className={styles.infoWrapper}>
                <button
                  type="button"
                  className={styles.infoButton}
                  aria-label="Concurrencia optimista con rowversion"
                  aria-describedby="promotion-version-rowversion-tooltip"
                >
                  <InfoIcon size={14} />
                </button>
                <div
                  id="promotion-version-rowversion-tooltip"
                  role="tooltip"
                  className={styles.infoTooltip}
                >
                  Identificador único de la versión actual del registro. Si otra persona guarda
                  cambios mientras editas, el sistema te avisará sin sobrescribir tu borrador.
                </div>
              </div>
            </div>
          ) : (
            <span />
          )}

          <div className={styles.actionButtons}>
            <GuardedLink href="/promotions" className={styles.cancelLink}>
              <ArrowLeftIcon />
              <span>Volver al listado</span>
            </GuardedLink>
            <Button type="submit" variant="primary" loading={isSubmitting} disabled={isSubmitting}>
              {mode === 'create' ? <PlusIcon /> : <SaveIcon />}
              <span>{mode === 'create' ? 'Crear promoción' : 'Guardar cambios'}</span>
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
