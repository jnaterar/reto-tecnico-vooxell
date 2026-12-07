import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { APP_ENV_VALUES, type AppEnv } from '../contracts/index.js';

const runtimeConfigSchema = z.object({
  appEnv: z.enum(APP_ENV_VALUES).default('local'),
  nodeEnv: z.enum(['development', 'test', 'production']).default('development'),
  auditActor: z.string().trim().min(1).default('consola-operador'),
  enableApiDocs: z.enum(['true', 'false']).optional(),
});

export interface RuntimeConfig {
  readonly appEnv: AppEnv;
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly auditActor: string;
  readonly allowInsecureLocalTls: boolean;
  readonly allowedOrigins: readonly string[];
  readonly apiDocsEnabled: boolean;
}

export interface SqlConnectionConfig {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  readonly encrypt: true;
  readonly trustServerCertificate: boolean;
}

/**
 * Carga un archivo .env de forma explícita si existe en el directorio indicado.
 * No falla si el archivo no existe (por ejemplo, en contenedores con env inyectado).
 */
export function loadEnvIfPresent(envFilePath = resolve(process.cwd(), '.env')): boolean {
  if (!existsSync(/* turbopackIgnore: true */ envFilePath)) {
    return false;
  }

  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFilePath);
    return true;
  }

  return false;
}

const sqlConfigSchema = z.object({
  host: z.string().trim().min(1).default('localhost'),
  port: z.coerce.number().int().min(1).max(65535).default(1433),
  database: z.string().trim().min(1).default('promociones_db'),
  user: z
    .string()
    .trim()
    .min(1)
    .default('promo_runtime')
    .refine((val) => val.toLowerCase() !== 'sa', {
      message: 'El usuario SQL de runtime no puede ser sa.',
    }),
  password: z.string().min(1, 'MSSQL_RUNTIME_PASSWORD es obligatorio en runtime.'),
});

/**
 * Lee y valida la configuración base de runtime sin exigir conexión SQL activa,
 * manteniendo APP_ENV separado de NODE_ENV.
 */
export function loadRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const parsed = runtimeConfigSchema.parse({
    appEnv: env.APP_ENV || undefined,
    nodeEnv: env.NODE_ENV || undefined,
    auditActor: env.AUDIT_ACTOR || undefined,
    enableApiDocs: env.ENABLE_API_DOCS?.trim().toLowerCase() || undefined,
  });

  const rawOrigins = env.ALLOWED_ORIGINS ?? '';
  const allowedOrigins = rawOrigins
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  const apiDocsEnabled =
    parsed.enableApiDocs !== undefined
      ? parsed.enableApiDocs === 'true'
      : parsed.appEnv === 'local';

  return {
    appEnv: parsed.appEnv,
    nodeEnv: parsed.nodeEnv,
    auditActor: parsed.auditActor,
    // trustServerCertificate queda restringido estrictamente al entorno local.
    allowInsecureLocalTls: parsed.appEnv === 'local',
    allowedOrigins,
    apiDocsEnabled,
  };
}

/**
 * Lee y valida la configuración de conexión SQL de runtime (nunca sa).
 * Solo debe invocarse en runtime del servidor/worker, nunca durante next build.
 */
export function loadSqlConfig(env: NodeJS.ProcessEnv = process.env): SqlConnectionConfig {
  const runtime = loadRuntimeConfig(env);
  const parsed = sqlConfigSchema.parse({
    host: env.MSSQL_HOST || undefined,
    port: env.MSSQL_PORT || undefined,
    database: env.MSSQL_DATABASE || undefined,
    user: env.MSSQL_RUNTIME_USER || undefined,
    password: env.MSSQL_RUNTIME_PASSWORD,
  });

  const normalizedHost =
    runtime.allowInsecureLocalTls && (parsed.host === '127.0.0.1' || parsed.host === '::1')
      ? 'localhost'
      : parsed.host;

  return {
    host: normalizedHost,
    port: parsed.port,
    database: parsed.database,
    user: parsed.user,
    password: parsed.password,
    encrypt: true,
    trustServerCertificate: runtime.allowInsecureLocalTls,
  };
}

export interface WorkerConfig {
  readonly pollIntervalMs: number;
  readonly tickIntervalMs: number;
  readonly totalTicks: number;
  readonly totalProducts: number;
  readonly failureProbability: number;
  readonly failureTickOverride: number | null;
  readonly heartbeatTimeoutSeconds: number;
  readonly recoveryIntervalMs: number;
  readonly maxSqlRetries: number;
}

const workerConfigSchema = z.object({
  pollIntervalMs: z.coerce.number().int().min(50).max(60_000).default(1500),
  tickIntervalMs: z.coerce.number().int().min(10).max(60_000).default(2000),
  totalTicks: z.coerce.number().int().min(2).max(120).default(30),
  totalProducts: z.coerce.number().int().min(10).max(1_000_000).default(120),
  failureProbability: z.coerce.number().min(0).max(1).default(0.2),
  failureTickOverride: z.coerce.number().int().min(1).max(120).nullable().default(null),
  heartbeatTimeoutSeconds: z.coerce.number().int().min(1).max(3600).default(30),
  recoveryIntervalMs: z.coerce.number().int().min(50).max(300_000).default(10_000),
  maxSqlRetries: z.coerce.number().int().min(1).max(20).default(5),
});

/**
 * Configuración privada del worker. Los valores por defecto cumplen ~60s (30 ticks x 2s),
 * probabilidad 0.2 y recuperación a los 30s; los overrides son solo para tests/demo privados.
 */
export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  return workerConfigSchema.parse({
    pollIntervalMs: env.WORKER_POLL_INTERVAL_MS || undefined,
    tickIntervalMs: env.WORKER_TICK_INTERVAL_MS || undefined,
    totalTicks: env.WORKER_TOTAL_TICKS || undefined,
    totalProducts: env.WORKER_TOTAL_PRODUCTS || undefined,
    failureProbability: env.WORKER_FAILURE_PROBABILITY ?? undefined,
    failureTickOverride: env.WORKER_FAILURE_TICK || null,
    heartbeatTimeoutSeconds: env.WORKER_HEARTBEAT_TIMEOUT_SECONDS || undefined,
    recoveryIntervalMs: env.WORKER_RECOVERY_INTERVAL_MS || undefined,
    maxSqlRetries: env.WORKER_MAX_SQL_RETRIES || undefined,
  });
}
