'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDownIcon } from '@promotion-console/ui-kit';
import styles from './SwaggerDocsView.module.css';

interface SwaggerUiBundleConfig {
  readonly url: string;
  readonly domNode: HTMLElement;
  readonly validatorUrl: null;
  readonly supportedSubmitMethods: readonly ('get' | 'post' | 'put')[];
  readonly docExpansion: 'list' | 'full' | 'none';
  readonly defaultModelsExpandDepth: number;
  readonly displayRequestDuration: boolean;
  readonly tryItOutEnabled: boolean;
  readonly persistAuthorization: boolean;
}

type SwaggerUiBundleFn = (config: SwaggerUiBundleConfig) => unknown;

interface GlobalWithSwagger {
  SwaggerUIBundle?: SwaggerUiBundleFn;
}

const SWAGGER_CSS_URL = '/api/docs/assets/swagger-ui.css';
const SWAGGER_BUNDLE_URL = '/api/docs/assets/swagger-ui-bundle.js';
const OPENAPI_SPEC_URL = '/api/docs/openapi.json';

export function SwaggerDocsView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [activeInfoPanel, setActiveInfoPanel] = useState<'notice' | 'contract' | null>(null);
  const isNoticeExpanded = activeInfoPanel === 'notice';
  const isContractNotesExpanded = activeInfoPanel === 'contract';

  useEffect(() => {
    let isCancelled = false;

    const mountSwaggerUi = (): void => {
      if (isCancelled || !containerRef.current) {
        return;
      }

      const globalObj = globalThis as unknown as GlobalWithSwagger;
      const swaggerUiBundle = globalObj.SwaggerUIBundle;
      if (typeof swaggerUiBundle !== 'function') {
        setStatus('error');
        return;
      }

      containerRef.current.replaceChildren();
      swaggerUiBundle({
        url: OPENAPI_SPEC_URL,
        domNode: containerRef.current,
        validatorUrl: null,
        supportedSubmitMethods: ['get', 'post', 'put'],
        docExpansion: 'list',
        defaultModelsExpandDepth: -1,
        displayRequestDuration: true,
        tryItOutEnabled: false,
        persistAuthorization: false,
      });
      setStatus('ready');
    };

    const existingCss = document.querySelector(`link[href="${SWAGGER_CSS_URL}"]`);
    if (!existingCss) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = SWAGGER_CSS_URL;
      document.head.appendChild(link);
    }

    const globalObj = globalThis as unknown as GlobalWithSwagger;
    if (typeof globalObj.SwaggerUIBundle === 'function') {
      mountSwaggerUi();
      return () => {
        isCancelled = true;
      };
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${SWAGGER_BUNDLE_URL}"]`,
    );
    const script = existingScript ?? document.createElement('script');

    const handleLoad = (): void => {
      mountSwaggerUi();
    };
    const handleError = (): void => {
      if (!isCancelled) {
        setStatus('error');
      }
    };

    script.addEventListener('load', handleLoad);
    script.addEventListener('error', handleError);

    if (!existingScript) {
      script.src = SWAGGER_BUNDLE_URL;
      script.async = true;
      document.body.appendChild(script);
    }

    return () => {
      isCancelled = true;
      script.removeEventListener('load', handleLoad);
      script.removeEventListener('error', handleError);
    };
  }, []);

  return (
    <section className={styles.page} aria-labelledby="api-docs-title">
      <header className={styles.header}>
        <h1 id="api-docs-title" className={styles.title}>
          Documentación OpenAPI
        </h1>
        <p className={styles.subtitle}>
          Referencia interactiva de los endpoints reales de la consola. Las peticiones desde esta
          página apuntan al mismo origen actual y no utilizan recursos externos ni validador remoto.
        </p>
      </header>

      <div className={styles.contractSection}>
        <div className={styles.accordionItem} role="note" aria-label="Aviso de uso seguro">
          <button
            type="button"
            className={styles.accordionTrigger}
            aria-expanded={isNoticeExpanded}
            aria-controls="api-docs-usage-notes"
            onClick={() => setActiveInfoPanel((prev) => (prev === 'notice' ? null : 'notice'))}
          >
            <span className={styles.accordionTitle}>
              <span>Entorno de pruebas locales</span>
            </span>
            <ChevronDownIcon
              className={
                isNoticeExpanded
                  ? `${styles.noticeChevron} ${styles.noticeChevronOpen}`
                  : styles.noticeChevron
              }
            />
          </button>

          {isNoticeExpanded ? (
            <div id="api-docs-usage-notes" className={styles.accordionBody}>
              <p className={styles.noticeText}>
                <strong>Las operaciones POST y PUT modifican datos reales de esta base.</strong>{' '}
                Utiliza datos ficticios al probar operaciones de escritura; los ejemplos mostrados
                no garantizan que los IDs o códigos estén disponibles en la base actual. Antes de
                editar con <code>PUT</code>, consulta <code>GET /api/promotions/{'{id}'}</code> para
                obtener la versión vigente (<code>expectedVersion</code>).
              </p>
            </div>
          ) : null}
        </div>

        <div className={styles.accordionItem}>
          <button
            type="button"
            className={styles.accordionTrigger}
            aria-expanded={isContractNotesExpanded}
            aria-controls="api-docs-contract-notes"
            onClick={() => setActiveInfoPanel((prev) => (prev === 'contract' ? null : 'contract'))}
          >
            <span className={styles.accordionTitle}>
              <span>Notas clave del contrato y reglas de validación</span>
            </span>
            <ChevronDownIcon
              className={
                isContractNotesExpanded
                  ? `${styles.noticeChevron} ${styles.noticeChevronOpen}`
                  : styles.noticeChevron
              }
            />
          </button>

          {isContractNotesExpanded ? (
            <div id="api-docs-contract-notes" className={styles.accordionBody}>
              <ol className={styles.contractList}>
                <li className={styles.contractItem}>
                  <strong>Importes decimales canónicos:</strong> los montos y porcentajes se envían
                  como cadenas decimales exactas (<code>decimal(18,2)</code>), sin notación
                  científica ni valores no finitos.
                </li>
                <li className={styles.contractItem}>
                  <strong>Fechas en zona America/Lima:</strong> los campos <code>startDate</code> y{' '}
                  <code>endDate</code> usan formato <code>YYYY-MM-DD</code> y la vigencia se evalúa
                  respecto al día actual en <code>America/Lima</code>.
                </li>
                <li className={styles.contractItem}>
                  <strong>Concurrencia optimista (expectedVersion):</strong> las actualizaciones
                  requieren el token <code>rowversion</code> hexadecimal (<code>0x</code> + 16
                  dígitos) y responden <code>409</code> ante conflicto sin sobrescribir datos.
                </li>
                <li className={styles.contractItem}>
                  <strong>Recálculo asíncrono y exclusión global:</strong>{' '}
                  <code>POST /api/recalculations</code> responde inmediatamente <code>202</code> con
                  el ID encolado y garantiza exclusión mutua global mediante{' '}
                  <code>sp_getapplock</code>.
                </li>
                <li className={styles.contractItem}>
                  <strong>Simulación de ~60 s y fallo 0.2:</strong> el worker independiente persiste
                  el avance por lotes durante ~60 s y aplica un sorteo único por ejecución con
                  probabilidad de fallo <code>0.2</code>.
                </li>
                <li className={styles.contractItem}>
                  <strong>Seguridad same-origin:</strong> todas las mutaciones validan los
                  encabezados <code>Origin</code> y <code>Sec-Fetch-Site</code> contra el origen
                  permitido de la consola.
                </li>
              </ol>
            </div>
          ) : null}
        </div>
      </div>

      {status === 'loading' ? (
        <p className={styles.statusMessage} role="status">
          Cargando interfaz Swagger UI local…
        </p>
      ) : null}

      {status === 'error' ? (
        <p className={styles.errorMessage} role="alert">
          No se pudieron cargar los recursos locales de Swagger UI. Verifica que la documentación
          esté habilitada en este ambiente.
        </p>
      ) : null}

      <div
        ref={containerRef}
        className={styles.swaggerContainer}
        aria-label="Explorador interactivo Swagger UI"
      />

      <div className={styles.specActionRow}>
        <a href={OPENAPI_SPEC_URL} target="_blank" rel="noreferrer" className={styles.specLink}>
          <span>Abrir especificación OpenAPI (JSON)</span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 3h6v6" />
            <path d="M10 14 21 3" />
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          </svg>
        </a>
      </div>
    </section>
  );
}
