# Changelog

Todos los cambios relevantes de este proyecto se documentan en este archivo.

El formato está basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y este proyecto sigue [Semantic Versioning](https://semver.org/lang/es/).

## [1.0.0] - 2026-12-07

### Agregado

- **Gestión comercial de promociones (RF-01 a RF-05):** Listado paginado en servidor con filtros por categoría, tipo, estado y vigencia (`America/Lima`), alta y edición dinámica con validación Zod + SQL Server para las cuatro mecánicas (`PORCENTAJE`, `MONTO_FIJO`, `DOS_POR_UNO`, `PRECIO_ESPECIAL`), activación/desactivación e historial transaccional de cambios (`promocion_historial`).
- **Concurrencia optimista con `ROWVERSION`:** Control atómico mediante token hexadecimal (`expectedVersion`) en procedimientos almacenados, con detección de conflictos `409 VERSION_CONFLICT` y preservación del borrador en interfaz sin sobrescritura silenciosa.
- **Recálculo asíncrono de precios:** Ejecución desacoplada en `apps/worker` con exclusión global mediante `sp_getapplock`, _fencing tokens_ por propietario, _heartbeat_ con recuperación automática ante interrupciones, monitoreo en tiempo casi real e historial de ejecuciones.
- **Búsqueda y ordenamiento en servidor:** Paginación real (`OFFSET/FETCH`) con conteo consistente, búsqueda y ordenamiento por columnas permitidas en servidor.
- **Documentación OpenAPI local:** Especificación OpenAPI `3.0.3` (`1.0.0`) y visor local en `/api-docs` alineado con los contratos HTTP y esquemas Zod.
- **Consola responsive e identidad visual:** Interfaz accesible en español basada en `@promotion-console/ui-kit` compilado con Vite, estilos con CSS Modules y soporte responsive.
