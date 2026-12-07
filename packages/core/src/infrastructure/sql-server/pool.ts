import sql from 'mssql';
import { loadSqlConfig, type SqlConnectionConfig } from '../../config/index.js';

let sharedPoolPromise: Promise<sql.ConnectionPool> | null = null;

export function createSqlPool(config: SqlConnectionConfig): Promise<sql.ConnectionPool> {
  return new sql.ConnectionPool({
    server: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30_000,
    },
    options: {
      encrypt: config.encrypt,
      trustServerCertificate: config.trustServerCertificate,
    },
  }).connect();
}

/**
 * Pool reutilizable por proceso para handlers Next.js / worker.
 */
export function getSqlPool(config?: SqlConnectionConfig): Promise<sql.ConnectionPool> {
  if (!sharedPoolPromise) {
    const resolvedConfig = config ?? loadSqlConfig();
    sharedPoolPromise = createSqlPool(resolvedConfig).catch((error: unknown) => {
      sharedPoolPromise = null;
      throw error;
    });
  }
  return sharedPoolPromise;
}

export async function closeSqlPool(): Promise<void> {
  if (!sharedPoolPromise) {
    return;
  }
  const pool = await sharedPoolPromise.catch(() => null);
  sharedPoolPromise = null;
  if (pool) {
    await pool.close();
  }
}
