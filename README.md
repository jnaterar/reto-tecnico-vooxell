# Consola de promociones y recálculo de precios

> Estado actual: **Listo para evaluación** (Etapas 0–10 completadas, incluyendo UI kit con SVGR + Storybook, OpenAPI/Swagger UI local, auditoría de seguridad/origen, protección de borradores y suite reproducible Docker E2E). Queda explícitamente marcada como **NO VERIFICADA** la portabilidad en Windows Intel/AMD.

## Resumen ejecutivo de arquitectura

Monorepo **npm workspaces** con arquitectura hexagonal ligera y separación estricta entre dominio, UI kit, aplicación web y worker asíncrono:

- **`packages/core` (`@promotion-console/core`)**: dominio, esquemas Zod, reglas cruzadas, casos de uso, configuración por ambiente (`local` / `qa` / `production`) y adaptadores `mssql` desacoplados de Next.js y del worker.
- **`packages/ui-kit` (`@promotion-console/ui-kit`)**: librería de componentes (`Button`, `StatusBadge`, `DataTable<T>`, `Input`, `Select`, `Checkbox`, `Switch`, `DatePicker`) e iconos SVGR propios compilada con Vite en modo librería (`dist/` ESM + `.d.ts` + CSS tokens) con `react`/`react-dom` como `peerDependencies`.
- **`apps/web` (`@promotion-console/web`)**: Next.js 16 App Router (`output: 'standalone'`) con Server Components para lecturas iniciales, Route Handlers delgados (`/api/promotions`, `/api/recalculations`, `/api/catalog`, `/api/health`, `/api/docs/*`), header sticky con footer institucional, búsqueda y ordenamiento en servidor (`q`, `sortBy`, `sortDir`), historial desplegable, vista responsive móvil y Swagger UI local (`/api-docs`).
- **`apps/worker` (`@promotion-console/worker`)**: proceso Node.js independiente que sondea ejecuciones `PENDIENTE`, reclama bajo `sp_getapplock` con `worker_token` (*fencing*), simula ~60 s de recálculo con latido (`heartbeat`) y recupera ejecuciones huérfanas tras >30 s sin latido.
- **SQL Server 2022 (`sql/`)**: toda creación, edición, cambio de estado, seed, listado con búsqueda/ordenamiento (`sp_promocion_listar`, `sp_promocion_historial_listar`, `sp_recalculo_listar`) y transición de recálculo se ejecuta exclusivamente mediante procedimientos almacenados (`SET XACT_ABORT ON`, `ROWVERSION`, `promocion_historial` en la misma transacción). El usuario runtime (`promo_runtime`) tiene `DENY INSERT, UPDATE, DELETE` sobre las tablas y solo permiso `EXECUTE` sobre SPs públicos.

## Inicio rápido (Quickstart)

1. Copia el archivo de variables de entorno de ejemplo y define tus contraseñas locales en `.env`:

   ```bash
   cp .env.example .env
   ```

2. Instala las dependencias del monorepo:

   ```bash
   npm install
   ```

3. Levanta SQL Server 2022, ejecuta migraciones/seed idempotentes y arranca `web` y `worker` en Docker:

   ```bash
   npm run dev:up
   ```

> Si prefieres levantar el modo integrado compilado (`standalone` sin recarga en caliente), usa `docker compose up -d --build --wait` (recuerda detener antes el modo desarrollo con `npm run dev:stop`, ya que comparten puertos y volumen).

## Accesos principales

- **Consola web (Promociones)**: `http://127.0.0.1:3000/promotions`
- **Monitor de recálculo**: `http://127.0.0.1:3000/recalculations`
- **Documentación OpenAPI interactiva (Swagger UI)**: `http://127.0.0.1:3000/api-docs` *(habilitada por defecto en `APP_ENV=local`)*
- **Catálogo de componentes (Storybook)**: `npm run storybook` → `http://127.0.0.1:6006`
- **Healthcheck web**: `http://127.0.0.1:3000/api/health`

## Comandos de verificación

- `npm run verify`: ejecuta `format:check`, `lint`, `typecheck`, `test` (unitarios), `build` (`standalone` sin DB), `test:sql`, `test:http`, `test:recalc`, `test:browser` (Playwright Chromium), `test:openapi` y `test:standalone`.
- `npm run test:docker`: levanta un proyecto Docker Compose aislado (`reto-vooxell-natera-e2e` en puertos `11433`/`3100`), valida permisos de `promo_runtime`, seguridad `assertSameOrigin`, recálculo completo, persistencia tras reinicio y recuperación tras caída del worker.
- `npm run storybook:build`: genera el sitio estático de Storybook en `packages/ui-kit/storybook-static`.

## Entorno y versiones verificadas

Verificado en este equipo (MacBook Pro M3, `arm64`):

- **Sistema operativo**: macOS `27.2.1` (build `26B131`), arquitectura host `arm64`
- **Node.js / npm (desarrollo local)**: `v26.13.0` / `11.20.0` *(dentro de Docker `web`/`worker` usan `node:22.23.4-slim`, compatible con `engines >= 20.9.0`)*
- **Git**: `2.54.0 (Apple Git-157)`
- **Docker**: `29.9.2` (Docker Desktop, `Architecture=aarch64`, `OSType=linux`)
- **Docker Compose**: `v5.6.1`
- **SQL Server (contenedor `linux/amd64`)**:
  - Referencia fijada: `mcr.microsoft.com/mssql/server:2022-latest@sha256:11927f5edc5122658e90b3a80ee36e8aef779310bf771415c1d89271859c73fd`
  - Versión SQL: `Microsoft SQL Server 2022 (RTM-CU27-GDR) (KB5129300) - 16.0.4315.2 (X64)` — `Developer Edition (64-bit)` sobre Ubuntu 22.04.5 LTS
  - Ruta `sqlcmd` en contenedor: `/opt/mssql-tools18/bin/sqlcmd`

> **Notas de portabilidad y emulación**:
> - En Mac M3 (`arm64`), SQL Server 2022 corre bajo emulación `linux/amd64`, configuración no soportada oficialmente por Microsoft. `web` y `worker` se construyen de forma nativa para la arquitectura del host.
> - Para ejecución cómoda en Docker Desktop sobre Mac M3 se recomienda asignar al menos 4 GB de RAM a la VM de Docker.
> - La portabilidad en **Windows Intel/AMD** con contenedores Linux está **NO VERIFICADA** en esta máquina.

## Arranque rápido con Docker Compose (sin Node ni SQL en el host)

### 1. Prerrequisitos

- Docker Engine y Docker Compose v2+.
- Puertos locales disponibles en `127.0.0.1`: `3000` (web) y `1433` (SQL Server, configurable).

### 2. Configurar variables de entorno

Copia el archivo de ejemplo (sin secretos) a `.env` y define contraseñas fuertes:

```bash
cp .env.example .env
```

> Si alguna contraseña contiene `#`, envuélvela entre comillas dobles (`"..."`) en `.env`.

| Variable | Obligatoria | Default | Alcance |
|---|---|---|---|
| `MSSQL_SA_PASSWORD` | Sí | — | Bootstrap e inicialización (`sqlserver`, `db-init`) |
| `MSSQL_RUNTIME_PASSWORD` | Sí | — | Runtime con privilegios mínimos (`db-init`, `web`, `worker`) |
| `MSSQL_RUNTIME_USER` | No | `promo_runtime` | Usuario SQL sin DML directo (`db-init`, `web`, `worker`) |
| `MSSQL_DATABASE` | No | `promociones_db` | Base de datos de negocio |
| `MSSQL_PORT` | No | `1433` | Puerto publicado en `127.0.0.1` para SQL Server |
| `WEB_PORT` | No | `3000` | Puerto publicado en `127.0.0.1` para `web` |
| `APP_ENV` | No | `local` | Entorno lógico (`local` habilita `trustServerCertificate` para certificado autofirmado del contenedor SQL) |
| `AUDIT_ACTOR` | No | `consola-operador` | Actor fijo registrado en auditoría e historial |
| `ALLOWED_ORIGINS` | No | *(vacío)* | Orígenes adicionales permitidos para mutaciones HTTP |
| `ENABLE_API_DOCS` | No | *(según `APP_ENV`)* | Habilita o deshabilita `/api-docs` y `/api/docs/*` (`true` por defecto solo cuando `APP_ENV=local`) |

> Dentro de Docker Compose, `web` y `worker` corren con `NODE_ENV=production`, `APP_ENV=${APP_ENV:-local}` y `MSSQL_HOST=sqlserver` (red interna). Ningún secreto se incrusta en las imágenes ni en la salida `standalone`.

### 3. Construir y levantar todos los servicios

```bash
docker compose up -d --build --wait
```

Orden de arranque garantizado por Compose:
1. `sqlserver` inicia y valida readiness con `SELECT 1` (`healthy`).
2. `db-init` espera a `sqlserver` sano, crea la base y el usuario runtime, ejecuta `001-schema.sql` → `002-procedures.sql` → `003-seed.sql` → `004-permissions.sql` de forma idempotente y termina con código `0`.
3. `web` (Next.js standalone, usuario no root `node`) y `worker` (Node.js, usuario no root `node`, simulación estándar `30` ticks × `2000 ms` y probabilidad de fallo `0.2`) inician solo tras `db-init` exitoso.

### 4. URLs locales y servicios

- **Listado de promociones**: `http://127.0.0.1:3000/promotions`
- **Monitor de recálculo**: `http://127.0.0.1:3000/recalculations`
- **Documentación OpenAPI / Swagger UI (solo `APP_ENV=local` por defecto)**: `http://127.0.0.1:3000/api-docs` (especificación JSON en `/api/docs/openapi.json`)
- **Healthcheck web**: `http://127.0.0.1:3000/api/health`
- **SQL Server (loopback desarrollo)**: `127.0.0.1:1433` (sin exposición a red externa)
- **Worker**: proceso interno sin puerto público. Su healthcheck en Compose valida **liveness** del proceso Node (`/proc/1/cmdline`), no disponibilidad de SQL Server; si SQL cae temporalmente, el worker registra `worker.cycle_sql_error` y reintenta con backoff acotado (hasta `10 s`). No confundir *proceso vivo* con *servicio listo*, *trabajo reclamado* o *trabajo terminado*.

## Persistencia, reinicio y logs

### Verificar estado y consultar logs (sin exponer credenciales)

```bash
docker compose ps -a
docker compose logs --tail=50 db-init web worker
```

### Detener y volver a levantar conservando datos

**Detener contenedores no borra los datos.** El volumen `reto-vooxell-natera_sqlserver-data` conserva la base de datos y al reiniciar `db-init` vuelve a ejecutarse de manera idempotente sin duplicar el seed:

```bash
docker compose stop
docker compose up -d --wait
```

> [!WARNING]
> **Operaciones destructivas**: No ejecutes `docker compose down -v`, `docker volume rm` ni `docker volume prune` si deseas conservar los datos del volumen `reto-vooxell-natera_sqlserver-data`. Cambiar el nombre del proyecto Compose (`-p otro-nombre`) crea un volumen nuevo vacío y **no migra datos** desde el proyecto anterior.

### Flujo de desarrollo completo en Docker

Para trabajar con recarga en caliente (`web`, `worker`, `core` y `ui-kit` compilado a `dist/`) dentro de contenedores aislados del `node_modules` del host:

```bash
npm run dev:up       # Levanta sqlserver, db-init, packages-watch, web y worker (espera máx. 180s)
npm run dev:status   # Muestra servicios activos y terminados (ps -a)
npm run dev:logs     # Sigue logs (opcional: npm run dev:logs -- worker)
npm run dev:stop     # Detiene los contenedores conservando sqlserver-data
npm run dev:db-init  # Re-ejecuta explícitamente scripts SQL idempotentes
```

- `docker-compose.yml` actúa como configuración base de ejecución integrada parametrizable (`APP_ENV=local|qa|production`), no como despliegue productivo verificado. `docker-compose.dev.yml` añade únicamente el override de desarrollo (`APP_ENV=local`, `NODE_ENV=development`).
- **Exclusión mutua**: el modo integrado y el modo desarrollo comparten el proyecto `reto-vooxell-natera`, los puertos loopback (`127.0.0.1:3000`, `127.0.0.1:1433`) y el volumen `sqlserver-data`, por lo que no pueden ejecutarse simultáneamente. Al volver a ejecución integrada, usa `npm run dev:stop` y `docker compose up -d --build --wait --remove-orphans` para retirar `packages-watch` sin perder datos.

### Troubleshooting rápido

- **Puerto `1433` o `3000` ocupado**: ajusta `MSSQL_PORT` o `WEB_PORT` en `.env` (por ejemplo `MSSQL_PORT=11433`, `WEB_PORT=3100`).
- **Validar SQL Server manualmente** (usando `SQLCMDPASSWORD` sin exponer contraseña en argumentos):
  ```bash
  set -a && source .env && set +a
  SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" docker compose exec -T -e SQLCMDPASSWORD sqlserver \
    /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -Q "SELECT 1 AS ready"
  ```
- **Aislamiento para pruebas limpias**: usa un proyecto separado con `-p reto-vooxell-natera-e2e` y puertos libres para no interferir con tu entorno de desarrollo (`reto-vooxell-natera`).

## Desarrollo local y pruebas del monorepo

```bash
npm ci
npm run build        # compila core, ui-kit, worker y web (standalone, sin DB viva)
npm run typecheck    # verificación TypeScript strict en todos los workspaces
npm run lint         # ESLint flat config
npm run format:check # Prettier
npm run test         # Vitest unitario en workspaces (sin requerir DB viva)
npm run test:sql     # Pruebas SQL reales contra promociones_test_db
npm run test:openapi # Validación OpenAPI (sintaxis, paridad, Zod/Ajv) y E2E Chromium/DB aislada
npm run test:docker  # E2E completo contra Docker Compose aislado (reto-vooxell-natera-e2e, puertos 11433/3100; requiere .env y Playwright Chromium)
npm run storybook        # inicia Storybook de @promotion-console/ui-kit en http://127.0.0.1:6006 (solo loopback, sin DB/worker/Next)
npm run storybook:build  # genera la versión estática local en packages/ui-kit/storybook-static (no publicada remotamente)
npm run verify           # Batería integral (format, lint, typecheck, test, build, test:sql, test:http, test:recalc, test:browser, test:standalone)
```

## Ambientes (`local`, `qa`, `production`)

Tanto `web` como `worker` reciben su configuración mediante variables de entorno procesadas por `@promotion-console/core/config` (`loadEnvIfPresent()`, `loadRuntimeConfig()`, `loadSqlConfig()` y `loadWorkerConfig()`): en desarrollo local leen `.env` si existe, y dentro de Docker Compose reciben las variables inyectadas por el servicio sin incrustar archivos `.env` en las imágenes ni en `.next/standalone`.

- **`NODE_ENV`** (`development` | `test` | `production`): controla el modo de ejecución de Node.js/Next.js. En Docker Compose, `web` y `worker` corren con `NODE_ENV=production` incluso cuando `APP_ENV=local`.
- **`APP_ENV`** (`local` | `qa` | `production`, predeterminado `local`): entorno lógico de aplicación independiente de `NODE_ENV`. Controla la confianza TLS hacia SQL Server (`encrypt` siempre es `true`, mientras que `trustServerCertificate` solo es `true` cuando `APP_ENV=local`) y la normalización local `127.0.0.1` / `::1` → `localhost` para compatibilidad SNI de `tedious`.
- **`ALLOWED_ORIGINS`** (lista separada por comas, vacía por defecto): orígenes adicionales aceptados por `assertSameOriginWithConfig` (`apps/web/src/server/origin-guard.ts`) en mutaciones HTTP (`POST`/`PUT`), además del origen derivado de `Host` (ignorando encabezados `X-Forwarded-Proto` / `X-Forwarded-Host` no confiables).

| Ambiente (`APP_ENV`) | `NODE_ENV` esperado | Confianza TLS (`sqlserver`) | `ALLOWED_ORIGINS` | Requisitos y estado de verificación |
|---|---|---|---|---|
| `local` | `development` (host) / `production` (Compose) | `encrypt: true`, `trustServerCertificate: true` | Vacío (same-origin local) o puertos locales adicionales | Verificado en MacBook Pro M3 con Docker Compose y SQL Server 2022 en contenedor. |
| `qa` | `production` | `encrypt: true`, `trustServerCertificate: false` | Dominio(s) HTTPS de QA si aplica | Soportado por configuración y validado en pruebas unitarias (`config/index.test.ts`), **sin despliegue QA real verificado**. Requiere certificado TLS de CA confiable en SQL Server. |
| `production` | `production` | `encrypt: true`, `trustServerCertificate: false` | Dominio(s) HTTPS productivos si aplica | Soportado por configuración y validado en pruebas unitarias (`config/index.test.ts`), **sin despliegue productivo verificado**. Requiere certificado TLS de CA confiable, secretos gestionados externamente y roles SQL separados. |

## Política de recálculo, decisiones y límites

### Decisiones técnicas principales

- **Monorepo npm workspaces con arquitectura hexagonal ligera**: `@promotion-console/core` (compilado con `tsc`) desacopla dominio, casos de uso y adaptadores `mssql` de Next.js y del worker; `@promotion-console/ui-kit` (compilado con Vite en modo librería + `vite-plugin-svgr` como dependencia de desarrollo) exporta `Button`, `StatusBadge`, `DataTable<T>`, controles de formulario (`Input`, `Select`, `Checkbox`, `Switch`, `DatePicker` con formato `DD-MM-YYYY`) y diez iconos SVG locales propios (`PlusIcon`, `SaveIcon`, `RefreshIcon`, `ArrowLeftIcon`, `ArrowRightIcon`, `EditIcon`, `InfoIcon`, `ChevronDownIcon`, `CheckIcon`, `CalendarIcon`, compatibles con `currentColor` y accesibles como decorativos por defecto) con `react`/`react-dom` como `peerDependencies`.
- **Integridad y auditoría en SQL Server**: toda creación, edición, cambio de estado (incluido el seed) y consulta paginada pasa por procedimientos almacenados (`sp_promocion_crear`, `sp_promocion_actualizar`, `sp_promocion_cambiar_estado`, `sp_promocion_listar`, `sp_promocion_historial_listar`, `sp_recalculo_listar`) con `SET XACT_ABORT ON`, concurrencia optimista mediante `ROWVERSION`, búsqueda/ordenamiento en servidor por whitelist (`q`, `sortBy`, `sortDir`) e inserción atómica en `promocion_historial` en la misma transacción. El usuario runtime (`promo_runtime`) tiene `DENY INSERT, UPDATE, DELETE` sobre las tablas.
- **Precisión decimal y reglas de dominio**: importes y porcentajes se validan con Zod y T-SQL (`sp_validar_decimal_canonico`, `sp_promocion_validar_reglas`) como cadenas decimales canónicas de hasta 2 decimales, evitando pérdida de precisión con `Number`.
- **Recálculo asíncrono persistido**: `POST /api/recalculations` usa `sp_getapplock` (`Exclusive`) y devuelve `202` inmediato (`PENDIENTE`) o `409` si ya hay ejecución activa; `apps/worker` reclama el trabajo con `worker_token` (fencing), sortea el fallo (`0.2`) **una sola vez por ejecución** y actualiza progreso/latido cada ~2 s (~60 s totales), recuperando huérfanos tras 30 s sin heartbeat.
- **Seguridad HTTP básica y protección de borradores**: `assertSameOriginWithConfig` protege mutaciones HTTP contra orígenes externos/malformados, y `UnsavedChangesContext` + `GuardedLink` + `beforeunload` evitan descartar cambios sin confirmar.

### Recálculo y seguridad HTTP

- **Exclusión global**: `POST /api/recalculations` usa `sp_getapplock` (`Exclusive`) y responde `202` inmediato (`PENDIENTE`) o `409` (`RECALCULATION_CONFLICT`) si ya existe una ejecución `PENDIENTE` o `EN_CURSO`.
- **Simulación estándar**: ~60 segundos (`30` ticks de `2000 ms`) y probabilidad de fallo `0.2` sorteada una sola vez al reclamar y persistida en SQL.
- **Fencing y recuperación**: cada actualización exige `estado = 'EN_CURSO'` y coincidencia de `worker_token`. Si el worker muere o la laptop entra en suspensión superando el timeout de latido (`30 s`), un worker nuevo marca la ejecución huérfana como `ERROR` (`sp_recalculo_recuperar_huerfanos`) sin reejecución automática.
- **Seguridad básica de origen (`assertSameOrigin`)**: defensa CSRF/same-origin para mutaciones HTTP (no sustituye autenticación). Rechaza orígenes externos, `Origin: null`, malformados, `0.0.0.0`, diferencias de esquema/puerto y encabezados `X-Forwarded-Proto` / `X-Forwarded-Host` no confiables; cuando `Origin` está ausente, valida `Sec-Fetch-Site`.

### Límites conocidos

- En formularios de promociones, los cambios sin guardar (`isDirty` de React Hook Form) están protegidos con confirmación accesible («¿Descartar los cambios?») ante acciones internas controladas por la aplicación («Volver al listado», «Cancelar y volver al listado», migas de pan, navegación superior del shell y «Cargar versión actual en el formulario» en conflicto 409), preservando clics modificados (`Ctrl`/`Cmd`+click, botón central, abrir en otra pestaña) y manteniendo `beforeunload` para recarga, cierre, salida del documento o mientras un guardado está en curso. **Límite restante**: los botones atrás/adelante del navegador (`popstate`) dentro del historial SPA no se interceptan porque Next.js 16 App Router no provee una API pública estable para cancelar `popstate` sin entradas ficticias ni *monkey patches* al historial.
- **Portabilidad Windows Intel/AMD**: la ejecución completa se verificó en macOS `arm64` con Docker `linux/amd64`; no se ejecutó en un host Windows Intel/AMD.
- **Healthcheck del worker**: valida *liveness* del proceso Node, no disponibilidad de SQL Server.

### Extras opcionales implementados

Los cuatro puntos extra opcionales del enunciado quedaron implementados y verificados localmente:

1. **Pruebas automatizadas críticas**: unitarias en `core` y `ui-kit` (Vitest + Testing Library), integración SQL/HTTP/worker real y pruebas E2E en navegador real (Playwright Chromium).
2. **Contenedores de un comando (`Dockerfile` + `docker-compose.yml`)**: `sqlserver`, `db-init`, `web` (`standalone`) y `worker`, validados con `npm run test:docker`.
3. **Iconos SVG como componentes con SVGR**: `vite-plugin-svgr` en `@promotion-console/ui-kit` con 10 iconos propios locales (`PlusIcon`, `SaveIcon`, `RefreshIcon`, `ArrowLeftIcon`, `ArrowRightIcon`, `EditIcon`, `InfoIcon`, `ChevronDownIcon`, `CheckIcon`, `CalendarIcon`), integrados en los componentes del kit y acciones principales de `apps/web`.
4. **Storybook para `@promotion-console/ui-kit`**: Storybook 11 (`@storybook/react-vite` + `@storybook/addon-docs`) con historias para `Button`, `StatusBadge`, `DataTable<T>`, controles de formulario e `Iconos SVGR`, ejecutable localmente en `http://127.0.0.1:6006` (`npm run storybook`) y compilable a `packages/ui-kit/storybook-static` (`npm run storybook:build`) sin despliegue remoto. Las historias importan fuentes `src/` del kit en desarrollo y quedan excluidas de `dist/`, `npm pack` e imágenes Docker; `apps/web` sigue consumiendo exclusivamente el paquete compilado `@promotion-console/ui-kit`.
5. **Documentación OpenAPI 3.0.3 + Swagger UI local (`/api-docs` y `/api/docs/openapi.json`)**: añadida para facilitar comprensión, pruebas manuales y defensa técnica de los 11 endpoints reales (`Promociones`, `Catálogo`, `Recálculos`, `Salud`). Usa assets locales de `swagger-ui-dist` sin CDN ni validador remoto (`validatorUrl: null`), apunta al mismo origen (`servers: [{ url: '/' }]`), restringe el acceso por defecto a `APP_ENV=local` (configurable explícitamente con `ENABLE_API_DOCS`) y mantiene intacta la protección `assertSameOrigin`. No sustituye las pruebas automatizadas ni cubre la lógica interna de SQL Server, worker o auditoría transaccional.

### Qué se haría distinto en producción

- Reemplazar `trustServerCertificate: true` (actualmente restringido a `APP_ENV=local`) por un certificado TLS emitido por una CA confiable en SQL Server.
- Separar roles SQL de mínimo privilegio por proceso (`promo_web_runtime` y `promo_worker_runtime`) y gestionar secretos mediante un vault/gestor externo.
- Incorporar observabilidad centralizada (logs estructurados, métricas, trazas y alertas sobre heartbeats vencidos o fallos del worker) y, si la organización lo exige en su perímetro interno, integrar autenticación/SSO corporativo (el reto prescinde intencionalmente de autenticación y usa `AUDIT_ACTOR` fijo).

## Uso de inteligencia artificial

Este proyecto utilizó asistencia de IA durante su desarrollo para estructuración del monorepo, generación supervisada de código SQL/TypeScript/React, diseño de pruebas automatizadas y redacción documental.

## Documentación del proyecto

- [docs/decisions.md](docs/decisions.md): decisiones técnicas y supuestos.
- [docs/acceptance.md](docs/acceptance.md): matriz de aceptación y estado de verificación (`PASADO` / `FALLADO` / `NO VERIFICADO`).
