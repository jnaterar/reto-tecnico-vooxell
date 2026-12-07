import { describe, expect, it } from 'vitest';
import { loadRuntimeConfig } from './index.js';

describe('loadRuntimeConfig', () => {
  it('permite APP_ENV=qa con NODE_ENV=production y desactiva TLS inseguro', () => {
    const config = loadRuntimeConfig({
      APP_ENV: 'qa',
      NODE_ENV: 'production',
      AUDIT_ACTOR: 'operador-qa',
    });

    expect(config.appEnv).toBe('qa');
    expect(config.nodeEnv).toBe('production');
    expect(config.auditActor).toBe('operador-qa');
    expect(config.allowInsecureLocalTls).toBe(false);
    expect(config.apiDocsEnabled).toBe(false);
  });

  it('habilita allowInsecureLocalTls únicamente cuando APP_ENV=local', () => {
    const config = loadRuntimeConfig({
      APP_ENV: 'local',
      NODE_ENV: 'development',
    });

    expect(config.appEnv).toBe('local');
    expect(config.allowInsecureLocalTls).toBe(true);
    expect(config.apiDocsEnabled).toBe(true);
  });

  it('restringe apiDocsEnabled a APP_ENV=local salvo habilitación explícita con ENABLE_API_DOCS', () => {
    expect(
      loadRuntimeConfig({
        APP_ENV: 'production',
        NODE_ENV: 'production',
      }).apiDocsEnabled,
    ).toBe(false);

    expect(
      loadRuntimeConfig({
        APP_ENV: 'qa',
        NODE_ENV: 'production',
        ENABLE_API_DOCS: 'true',
      }).apiDocsEnabled,
    ).toBe(true);

    expect(
      loadRuntimeConfig({
        APP_ENV: 'local',
        NODE_ENV: 'development',
        ENABLE_API_DOCS: 'false',
      }).apiDocsEnabled,
    ).toBe(false);
  });
});
