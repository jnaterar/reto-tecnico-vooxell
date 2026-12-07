import type { ApiErrorCode, ApiErrorPayload } from '@promotion-console/core/contracts';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | 'NETWORK_ERROR' | 'HTTP_ERROR';
  readonly activeExecutionId?: number;
  readonly details?: ReadonlyArray<{ readonly field: string; readonly message: string }>;

  constructor(params: {
    status: number;
    code: ApiErrorCode | 'NETWORK_ERROR' | 'HTTP_ERROR';
    message: string;
    activeExecutionId?: number;
    details?: ReadonlyArray<{ readonly field: string; readonly message: string }>;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.activeExecutionId = params.activeExecutionId;
    this.details = params.details;
  }
}

export async function apiRequest<TResponse>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT';
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<TResponse> {
  const { method = 'GET', body, signal } = options;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'No se pudo conectar con el servidor. Verifica tu conexión e intenta nuevamente.',
    });
  }

  let parsedBody: unknown = null;
  try {
    const text = await response.text();
    if (text.length > 0) {
      parsedBody = JSON.parse(text) as unknown;
    }
  } catch {
    // Respuesta no JSON: se mantiene null para usar el fallback de error HTTP.
  }

  if (!response.ok) {
    const errPayload =
      parsedBody && typeof parsedBody === 'object' ? (parsedBody as Partial<ApiErrorPayload>) : {};
    throw new ApiClientError({
      status: response.status,
      code: errPayload.code ?? 'HTTP_ERROR',
      message: errPayload.message ?? `Error inesperado del servidor (HTTP ${response.status}).`,
      activeExecutionId: errPayload.activeExecutionId,
      details: errPayload.details,
    });
  }

  return parsedBody as TResponse;
}
