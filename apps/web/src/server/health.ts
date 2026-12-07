import 'server-only';
import { loadEnvIfPresent, loadRuntimeConfig } from '@promotion-console/core/config';
import { buildHealthSnapshot } from '@promotion-console/core/server';

export function getWebHealthSnapshot() {
  loadEnvIfPresent();
  const config = loadRuntimeConfig();
  return buildHealthSnapshot(config);
}
