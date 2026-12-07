import { DomainError } from '@promotion-console/core/contracts';

function parseCanonicalHttpOrigin(rawOrigin: string): URL | null {
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed === 'null') {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.origin === 'null' || parsed.origin !== trimmed) {
      return null;
    }
    if (parsed.hostname === '0.0.0.0') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function resolveExpectedRequestOrigin(request: Request): string | null {
  const requestUrl = new URL(request.url);
  const hasForwardedHeaders =
    request.headers.has('x-forwarded-proto') || request.headers.has('x-forwarded-host');

  // En Docker standalone con HOSTNAME=0.0.0.0, request.url usa la dirección interna de escucha.
  // Además, Next.js standalone puede reescribir request.url a partir de X-Forwarded-*;
  // en ambos casos ignoramos los encabezados reenviados y derivamos desde Host sobre http:.
  if (requestUrl.hostname === '0.0.0.0' || hasForwardedHeaders) {
    const hostHeader = request.headers.get('host')?.trim();
    if (!hostHeader) {
      return null;
    }
    const protocol = hasForwardedHeaders ? 'http:' : requestUrl.protocol;
    const derived = parseCanonicalHttpOrigin(`${protocol}//${hostHeader}`);
    return derived ? derived.origin : null;
  }

  return requestUrl.origin;
}

/**
 * Defensa CSRF / same-origin para mutaciones HTTP (no sustituye autenticación).
 * Cuando el navegador omite Origin, valida Sec-Fetch-Site si está presente.
 */
export function assertSameOriginWithConfig(
  request: Request,
  allowedOrigins: readonly string[],
): void {
  const rawOrigin = request.headers.get('origin');
  const secFetchSite = request.headers.get('sec-fetch-site');

  if (rawOrigin !== null) {
    const parsedOrigin = parseCanonicalHttpOrigin(rawOrigin);
    if (!parsedOrigin) {
      throw new DomainError(
        'FORBIDDEN_ORIGIN',
        403,
        'Origen no autorizado para ejecutar esta operación.',
      );
    }

    const expectedOrigin = resolveExpectedRequestOrigin(request);
    const isAllowed =
      (expectedOrigin !== null && parsedOrigin.origin === expectedOrigin) ||
      allowedOrigins.includes(parsedOrigin.origin);

    if (!isAllowed) {
      throw new DomainError(
        'FORBIDDEN_ORIGIN',
        403,
        'Origen no autorizado para ejecutar esta operación.',
      );
    }
    return;
  }

  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    throw new DomainError('FORBIDDEN_ORIGIN', 403, 'Solicitud bloqueada por política de origen.');
  }
}
