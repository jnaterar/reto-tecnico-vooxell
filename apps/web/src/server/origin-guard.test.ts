import { describe, expect, it } from 'vitest';
import { DomainError } from '@promotion-console/core/contracts';
import { assertSameOriginWithConfig } from './origin-guard';

function makeRequest(url: string, headers: Record<string, string>): Request {
  return new Request(url, { method: 'POST', headers });
}

describe('assertSameOriginWithConfig', () => {
  it('acepta origen idéntico al de la petición', () => {
    const req = makeRequest('http://127.0.0.1:3000/api/promotions', {
      origin: 'http://127.0.0.1:3000',
    });
    expect(() => assertSameOriginWithConfig(req, [])).not.toThrow();
  });

  it('en Docker standalone (0.0.0.0) acepta el origen derivado de Host y rechaza 0.0.0.0', () => {
    const allowedReq = makeRequest('http://0.0.0.0:3000/api/promotions', {
      host: '127.0.0.1:3100',
      origin: 'http://127.0.0.1:3100',
    });
    expect(() => assertSameOriginWithConfig(allowedReq, [])).not.toThrow();

    const internalOriginReq = makeRequest('http://0.0.0.0:3000/api/promotions', {
      host: '127.0.0.1:3100',
      origin: 'http://0.0.0.0:3000',
    });
    expect(() => assertSameOriginWithConfig(internalOriginReq, [])).toThrowError(DomainError);
  });

  it('rechaza origen externo, Origin: null, malformados y diferencias de esquema o puerto', () => {
    const cases: Request[] = [
      makeRequest('http://127.0.0.1:3000/api/promotions', { origin: 'https://atacante.example' }),
      makeRequest('http://127.0.0.1:3000/api/promotions', { origin: 'null' }),
      makeRequest('http://127.0.0.1:3000/api/promotions', { origin: '' }),
      makeRequest('http://127.0.0.1:3000/api/promotions', { origin: 'no-es-una-url' }),
      makeRequest('http://127.0.0.1:3000/api/promotions', {
        origin: 'http://127.0.0.1:3000/ruta-extra',
      }),
      makeRequest('http://127.0.0.1:3000/api/promotions', {
        origin: 'https://127.0.0.1:3000',
      }),
      makeRequest('http://127.0.0.1:3000/api/promotions', {
        origin: 'http://127.0.0.1:3999',
      }),
    ];

    for (const req of cases) {
      expect(() => assertSameOriginWithConfig(req, [])).toThrowError(DomainError);
    }
  });

  it('no confía en encabezados X-Forwarded-* ni en Host falsificado cuando la URL no es 0.0.0.0', () => {
    const forwardedProtoReq = makeRequest('https://127.0.0.1:3100/api/promotions', {
      host: '127.0.0.1:3100',
      'x-forwarded-proto': 'https',
      origin: 'https://127.0.0.1:3100',
    });
    expect(() => assertSameOriginWithConfig(forwardedProtoReq, [])).toThrowError(DomainError);

    const forwardedHostReq = makeRequest('http://evil.example/api/promotions', {
      host: '127.0.0.1:3100',
      'x-forwarded-host': 'evil.example',
      origin: 'http://evil.example',
    });
    expect(() => assertSameOriginWithConfig(forwardedHostReq, [])).toThrowError(DomainError);

    const spoofedHostReq = makeRequest('http://127.0.0.1:3000/api/promotions', {
      host: 'evil.example',
      origin: 'http://evil.example',
    });
    expect(() => assertSameOriginWithConfig(spoofedHostReq, [])).toThrowError(DomainError);
  });

  it('conserva el contrato para peticiones sin Origin validando Sec-Fetch-Site', () => {
    const cliReq = makeRequest('http://127.0.0.1:3000/api/promotions', {});
    expect(() => assertSameOriginWithConfig(cliReq, [])).not.toThrow();

    const sameSiteReq = makeRequest('http://127.0.0.1:3000/api/promotions', {
      'sec-fetch-site': 'same-origin',
    });
    expect(() => assertSameOriginWithConfig(sameSiteReq, [])).not.toThrow();

    const crossSiteReq = makeRequest('http://127.0.0.1:3000/api/promotions', {
      'sec-fetch-site': 'cross-site',
    });
    expect(() => assertSameOriginWithConfig(crossSiteReq, [])).toThrowError(DomainError);
  });
});
