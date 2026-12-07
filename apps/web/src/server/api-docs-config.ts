import { loadEnvIfPresent, loadRuntimeConfig } from '@promotion-console/core/config';

export function isApiDocsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env === process.env) {
    loadEnvIfPresent();
  }
  return loadRuntimeConfig(env).apiDocsEnabled;
}
