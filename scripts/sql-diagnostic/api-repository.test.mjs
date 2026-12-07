import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sql from 'mssql';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DuplicatePromotionCodeError,
  PromotionNotFoundError,
  VersionConflictError,
  createPromotionSchema,
  listPromotionsQuerySchema,
  paginationQuerySchema,
  updatePromotionSchema,
} from '../../packages/core/dist/contracts/index.js';
import {
  createPromotion,
  createSqlPromotionRepository,
  getPromotionById,
  listCatalogProducts,
  listPromotionHistory,
  listPromotions,
  updatePromotion,
} from '../../packages/core/dist/server/index.js';

const ROOT_DIR = resolve(import.meta.dirname, '../..');
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(resolve(ROOT_DIR, '.env'));
  } catch {
    // Variables ya inyectadas.
  }
}

const TEST_DB = 'promociones_test_db';
const RUNTIME_USER = process.env.MSSQL_RUNTIME_USER || 'promo_runtime';
const RUNTIME_PASSWORD = process.env.MSSQL_RUNTIME_PASSWORD;
const SA_PASSWORD = process.env.MSSQL_SA_PASSWORD;
const rawHost = process.env.MSSQL_HOST || 'localhost';
const HOST = rawHost === '127.0.0.1' || rawHost === '::1' ? 'localhost' : rawHost;
const PORT = Number(process.env.MSSQL_PORT || '1433');

function splitBatches(sqlText) {
  return sqlText
    .split(/^\s*GO\s*;?\s*$/gim)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);
}

async function runBatches(pool, filePath, vars = {}) {
  let content = readFileSync(filePath, 'utf8');
  for (const [key, value] of Object.entries(vars)) {
    content = content.replaceAll(`$(${key})`, value);
  }
  for (const batch of splitBatches(content)) {
    await pool.request().batch(batch);
  }
}

let saMasterPool;
let saTestPool;
let runtimePool;

beforeAll(async () => {
  saMasterPool = await new sql.ConnectionPool({
    server: HOST,
    port: PORT,
    user: 'sa',
    password: SA_PASSWORD,
    database: 'master',
    options: { encrypt: true, trustServerCertificate: true },
  }).connect();

  await saMasterPool.request().batch(`
    IF DB_ID(N'${TEST_DB}') IS NOT NULL
    BEGIN
      ALTER DATABASE [${TEST_DB}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
      DROP DATABASE [${TEST_DB}];
    END;
    CREATE DATABASE [${TEST_DB}];
  `);

  saTestPool = await new sql.ConnectionPool({
    server: HOST,
    port: PORT,
    user: 'sa',
    password: SA_PASSWORD,
    database: TEST_DB,
    options: { encrypt: true, trustServerCertificate: true },
  }).connect();

  await saTestPool
    .request()
    .input('runtimeUser', sql.NVarChar(128), RUNTIME_USER)
    .batch(`
      IF DATABASE_PRINCIPAL_ID(@runtimeUser) IS NULL
      BEGIN
        DECLARE @sql NVARCHAR(MAX) =
          N'CREATE USER ' + QUOTENAME(@runtimeUser) +
          N' FOR LOGIN ' + QUOTENAME(@runtimeUser) +
          N' WITH DEFAULT_SCHEMA = dbo';
        EXEC sp_executesql @sql;
      END;
    `);

  await runBatches(saTestPool, resolve(ROOT_DIR, 'sql/001-schema.sql'));
  await runBatches(saTestPool, resolve(ROOT_DIR, 'sql/002-procedures.sql'));
  await runBatches(saTestPool, resolve(ROOT_DIR, 'sql/003-seed.sql'));
  await runBatches(saTestPool, resolve(ROOT_DIR, 'sql/004-permissions.sql'), {
    RUNTIME_USER,
  });

  runtimePool = await new sql.ConnectionPool({
    server: HOST,
    port: PORT,
    user: RUNTIME_USER,
    password: RUNTIME_PASSWORD,
    database: TEST_DB,
    options: { encrypt: true, trustServerCertificate: true },
  }).connect();
}, 60000);

afterAll(async () => {
  await runtimePool?.close();
  await saTestPool?.close();
  if (saMasterPool) {
    await saMasterPool.request().batch(`
      IF DB_ID(N'${TEST_DB}') IS NOT NULL
      BEGIN
        ALTER DATABASE [${TEST_DB}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
        DROP DATABASE [${TEST_DB}];
      END;
    `);
    await saMasterPool.close();
  }
});

describe('Repositorio SQL y casos de uso de promociones (Etapa 4)', () => {
  const repo = createSqlPromotionRepository(async () => runtimePool);

  it('lista promociones con filtros/paginación real y consulta catálogo', async () => {
    const catalog = await listCatalogProducts(repo);
    expect(catalog.length).toBe(8);
    expect(catalog[0].referencePrice).toMatch(/^\d+\.\d{2}$/);

    const page1 = await listPromotions(
      repo,
      listPromotionsQuerySchema.parse({ page: 1, pageSize: 2 }),
      '2026-07-01',
    );
    expect(page1.items).toHaveLength(2);
    expect(page1.total).toBe(6);
    expect(page1.totalPages).toBe(3);
    expect(page1.items[0].version).toMatch(/^0x[0-9A-F]{16}$/);

    const expired = await listPromotions(
      repo,
      listPromotionsQuerySchema.parse({ validity: 'VENCIDA', status: 'ACTIVA' }),
      '2026-07-01',
    );
    expect(expired.items.some((p) => p.code === 'PROMO-VERANO-VENCIDA')).toBe(true);
  });

  it('crea, actualiza con auditoría, detecta conflicto 409, código duplicado y 404', async () => {
    const input = createPromotionSchema.parse({
      code: 'API-TEST-01',
      name: 'Promoción API',
      category: 'ABARROTES',
      type: 'PORCENTAJE',
      parameters: { percentage: '12.50', capAmount: '20.00' },
      validFrom: '2026-07-01',
      validTo: '2026-12-31',
      isActive: true,
    });

    const created = await createPromotion(repo, input, 'consola-operador', '2026-07-01');
    expect(created.code).toBe('API-TEST-01');
    expect(created.updatedBy).toBe('consola-operador');

    await expect(
      createPromotion(repo, input, 'consola-operador', '2026-07-01'),
    ).rejects.toBeInstanceOf(DuplicatePromotionCodeError);

    const updated = await updatePromotion(
      repo,
      created.id,
      updatePromotionSchema.parse({
        expectedVersion: created.version,
        code: 'API-TEST-01',
        name: 'Promoción API Editada',
        category: 'ABARROTES',
        type: 'PORCENTAJE',
        parameters: { percentage: '15.00' },
        validFrom: '2026-07-01',
        validTo: '2026-12-31',
        isActive: false,
      }),
      'consola-operador',
      '2026-07-01',
    );
    expect(updated.name).toBe('Promoción API Editada');
    expect(updated.version).not.toBe(created.version);

    // Token obsoleto -> VersionConflictError (409)
    await expect(
      updatePromotion(
        repo,
        created.id,
        updatePromotionSchema.parse({
          expectedVersion: created.version,
          code: 'API-TEST-01',
          name: 'Intento Stale',
          category: 'ABARROTES',
          type: 'PORCENTAJE',
          parameters: { percentage: '18.00' },
          validFrom: '2026-07-01',
          validTo: '2026-12-31',
          isActive: true,
        }),
        'consola-operador',
        '2026-07-01',
      ),
    ).rejects.toBeInstanceOf(VersionConflictError);

    const history = await listPromotionHistory(
      repo,
      created.id,
      paginationQuerySchema.parse({ page: 1, pageSize: 20 }),
      '2026-07-01',
    );
    expect(history.total).toBe(2);
    expect(history.items[0].operation).toBe('ACTUALIZAR');
    expect(history.items[1].operation).toBe('CREAR');

    await expect(getPromotionById(repo, 999999, '2026-07-01')).rejects.toBeInstanceOf(
      PromotionNotFoundError,
    );
  });
});
