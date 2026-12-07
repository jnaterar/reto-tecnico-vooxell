import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import sql from 'mssql';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(import.meta.dirname, '../..');
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(resolve(ROOT_DIR, '.env'));
  } catch {
    // Permite ejecución en entornos donde las variables ya están inyectadas.
  }
}

const TEST_DB = 'promociones_test_db';
const RUNTIME_USER = process.env.MSSQL_RUNTIME_USER || 'promo_runtime';
const RUNTIME_PASSWORD = process.env.MSSQL_RUNTIME_PASSWORD;
const SA_PASSWORD = process.env.MSSQL_SA_PASSWORD;
const rawHost = process.env.MSSQL_HOST || 'localhost';
const HOST = rawHost === '127.0.0.1' || rawHost === '::1' ? 'localhost' : rawHost;
const PORT = Number(process.env.MSSQL_PORT || '1433');

if (!SA_PASSWORD || !RUNTIME_PASSWORD) {
  throw new Error('Se requieren MSSQL_SA_PASSWORD y MSSQL_RUNTIME_PASSWORD para las pruebas SQL.');
}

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
  if (TEST_DB === 'master' || TEST_DB === (process.env.MSSQL_DATABASE || 'promociones_db')) {
    throw new Error(`Guardia de seguridad: base de pruebas inválida (${TEST_DB}).`);
  }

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

  await saMasterPool
    .request()
    .input('runtimeUser', sql.NVarChar(128), RUNTIME_USER)
    .input('runtimePwd', sql.NVarChar(128), RUNTIME_PASSWORD)
    .batch(`
      IF SUSER_ID(@runtimeUser) IS NULL
      BEGIN
        DECLARE @sql NVARCHAR(MAX) =
          N'CREATE LOGIN ' + QUOTENAME(@runtimeUser) +
          N' WITH PASSWORD = ' + QUOTENAME(@runtimePwd, '''') +
          N', CHECK_POLICY = ON, CHECK_EXPIRATION = OFF';
        EXEC sp_executesql @sql;
      END;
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

describe('SQL Server 2022 - Modelo, SPs, auditoría, rowversion, permisos y recálculo', () => {
  it('seed es idempotente y audita cada promoción inicial', async () => {
    await runBatches(saTestPool, resolve(ROOT_DIR, 'sql/003-seed.sql'));

    const counts = await runtimePool.request().query(`
      SELECT
        (SELECT COUNT(*) FROM dbo.catalogo_producto) AS catalog_count,
        (SELECT COUNT(*) FROM dbo.promocion) AS promo_count,
        (SELECT COUNT(*) FROM dbo.promocion_historial WHERE operacion = 'CREAR') AS history_count
    `);

    expect(counts.recordset[0]).toEqual({
      catalog_count: 8,
      promo_count: 6,
      history_count: 6,
    });
  });

  it('usuario runtime no puede hacer DML directo ni alterar historial', async () => {
    await expect(
      runtimePool.request().query(`
        INSERT INTO dbo.promocion (codigo, nombre, categoria, tipo, parametros_json, vigente_desde, vigente_hasta, activo, actualizado_por)
        VALUES (N'BYPASS', N'Bypass', N'ABARROTES', 'PORCENTAJE', N'{"percentage":"10.00"}', '2026-01-01', '2026-12-31', 1, N'hacker')
      `),
    ).rejects.toThrow();

    await expect(
      runtimePool.request().query(`DELETE FROM dbo.promocion_historial`),
    ).rejects.toThrow();

    await expect(
      runtimePool.request().query(`UPDATE dbo.promocion SET activo = 0 WHERE id = 1`),
    ).rejects.toThrow();

    await expect(
      runtimePool
        .request()
        .input('raw', sql.NVarChar(100), '10.00')
        .input('campo', sql.NVarChar(60), 'percentage')
        .output('valor', sql.Decimal(18, 2))
        .execute('dbo.sp_validar_decimal_canonico'),
    ).rejects.toThrow();
  });

  it('rechaza >4 decimales, notación científica, tipos JSON incorrectos, claves duplicadas y desbordamiento', async () => {
    const invalidPayloads = [
      '{"percentage":"1.00001"}',
      '{"percentage":"10.000001"}',
      '{"percentage":"1.23456"}',
      '{"percentage":"1e1"}',
      '{"percentage":20}',
      '{"percentage":null}',
      '{}',
      '{"percentage":"10.00","percentage":"20.00"}',
      '{"percentage":"9999999999999999.00"}',
      '["10.00"]',
    ];

    for (const jsonPayload of invalidPayloads) {
      await expect(
        runtimePool
          .request()
          .input('codigo', sql.NVarChar(40), 'BAD-JSON-EDGE')
          .input('nombre', sql.NVarChar(120), 'Payload inválido')
          .input('categoria', sql.NVarChar(60), 'ABARROTES')
          .input('producto_codigo', sql.NVarChar(40), null)
          .input('tipo', sql.VarChar(20), 'PORCENTAJE')
          .input('parametros_json', sql.NVarChar(sql.MAX), jsonPayload)
          .input('vigente_desde', sql.Date, new Date('2026-02-01T00:00:00Z'))
          .input('vigente_hasta', sql.Date, new Date('2026-02-28T00:00:00Z'))
          .input('activo', sql.Bit, true)
          .input('usuario', sql.NVarChar(80), 'test-runner')
          .execute('dbo.sp_promocion_crear'),
      ).rejects.toThrow();
    }
  });

  it('valida 4 mecánicas, precisión decimal y rechaza entradas inválidas sin escribir', async () => {
    const validRes = await runtimePool
      .request()
      .input('codigo', sql.NVarChar(40), 'test-2x1-yogurt')
      .input('nombre', sql.NVarChar(120), '2x1 Yogurt')
      .input('categoria', sql.NVarChar(60), 'lacteos')
      .input('producto_codigo', sql.NVarChar(40), 'PROD-YOGURT-1L')
      .input('tipo', sql.VarChar(20), 'DOS_POR_UNO')
      .input('parametros_json', sql.NVarChar(sql.MAX), '{"productCode":"PROD-YOGURT-1L"}')
      .input('vigente_desde', sql.Date, new Date('2026-02-01T00:00:00Z'))
      .input('vigente_hasta', sql.Date, new Date('2026-02-28T00:00:00Z'))
      .input('activo', sql.Bit, true)
      .input('usuario', sql.NVarChar(80), 'test-runner')
      .execute('dbo.sp_promocion_crear');

    expect(validRes.recordset).toHaveLength(1);
    expect(validRes.recordset[0].codigo).toBe('TEST-2X1-YOGURT');
    expect(Buffer.isBuffer(validRes.recordset[0].version)).toBe(true);
    expect(validRes.recordset[0].version).toHaveLength(8);
    expect(validRes.recordset[0].version_hex).toMatch(/^0x[0-9A-F]{16}$/i);

    const beforeInvalid = await runtimePool
      .request()
      .query('SELECT COUNT(*) AS total FROM dbo.promocion');

    // Porcentaje fuera de rango (>90)
    await expect(
      runtimePool
        .request()
        .input('codigo', sql.NVarChar(40), 'BAD-PCT-95')
        .input('nombre', sql.NVarChar(120), 'Invalida')
        .input('categoria', sql.NVarChar(60), 'ABARROTES')
        .input('producto_codigo', sql.NVarChar(40), null)
        .input('tipo', sql.VarChar(20), 'PORCENTAJE')
        .input('parametros_json', sql.NVarChar(sql.MAX), '{"percentage":"95.00"}')
        .input('vigente_desde', sql.Date, new Date('2026-02-01T00:00:00Z'))
        .input('vigente_hasta', sql.Date, new Date('2026-02-28T00:00:00Z'))
        .input('activo', sql.Bit, true)
        .input('usuario', sql.NVarChar(80), 'test-runner')
        .execute('dbo.sp_promocion_crear'),
    ).rejects.toThrow();

    // Tres decimales (prohibido redondeo silencioso)
    await expect(
      runtimePool
        .request()
        .input('codigo', sql.NVarChar(40), 'BAD-DEC-3')
        .input('nombre', sql.NVarChar(120), 'Invalida 3 decimales')
        .input('categoria', sql.NVarChar(60), 'ABARROTES')
        .input('producto_codigo', sql.NVarChar(40), null)
        .input('tipo', sql.VarChar(20), 'PORCENTAJE')
        .input('parametros_json', sql.NVarChar(sql.MAX), '{"percentage":"12.345"}')
        .input('vigente_desde', sql.Date, new Date('2026-02-01T00:00:00Z'))
        .input('vigente_hasta', sql.Date, new Date('2026-02-28T00:00:00Z'))
        .input('activo', sql.Bit, true)
        .input('usuario', sql.NVarChar(80), 'test-runner')
        .execute('dbo.sp_promocion_crear'),
    ).rejects.toThrow();

    // Fecha fin < inicio
    await expect(
      runtimePool
        .request()
        .input('codigo', sql.NVarChar(40), 'BAD-DATES')
        .input('nombre', sql.NVarChar(120), 'Fechas invalidas')
        .input('categoria', sql.NVarChar(60), 'ABARROTES')
        .input('producto_codigo', sql.NVarChar(40), null)
        .input('tipo', sql.VarChar(20), 'PRECIO_ESPECIAL')
        .input('parametros_json', sql.NVarChar(sql.MAX), '{"price":"10.00"}')
        .input('vigente_desde', sql.Date, new Date('2026-03-10T00:00:00Z'))
        .input('vigente_hasta', sql.Date, new Date('2026-03-01T00:00:00Z'))
        .input('activo', sql.Bit, true)
        .input('usuario', sql.NVarChar(80), 'test-runner')
        .execute('dbo.sp_promocion_crear'),
    ).rejects.toThrow();

    const afterInvalid = await runtimePool
      .request()
      .query('SELECT COUNT(*) AS total FROM dbo.promocion');
    expect(afterInvalid.recordset[0].total).toBe(beforeInvalid.recordset[0].total);
  });

  it('detecta conflicto de concurrencia con rowversion sin sobrescribir ni agregar historial', async () => {
    const created = await runtimePool
      .request()
      .input('codigo', sql.NVarChar(40), 'CONC-TEST-01')
      .input('nombre', sql.NVarChar(120), 'Inicial')
      .input('categoria', sql.NVarChar(60), 'ABARROTES')
      .input('producto_codigo', sql.NVarChar(40), null)
      .input('tipo', sql.VarChar(20), 'PORCENTAJE')
      .input('parametros_json', sql.NVarChar(sql.MAX), '{"percentage":"10.00"}')
      .input('vigente_desde', sql.Date, new Date('2026-01-01T00:00:00Z'))
      .input('vigente_hasta', sql.Date, new Date('2026-12-31T00:00:00Z'))
      .input('activo', sql.Bit, true)
      .input('usuario', sql.NVarChar(80), 'editor-1')
      .execute('dbo.sp_promocion_crear');

    const row = created.recordset[0];
    const v1 = row.version;

    // Editor 1 actualiza con v1
    const updated = await runtimePool
      .request()
      .input('id', sql.Int, row.id)
      .input('expected_version', sql.Binary(8), v1)
      .input('codigo', sql.NVarChar(40), 'CONC-TEST-01')
      .input('nombre', sql.NVarChar(120), 'Actualizado Editor 1')
      .input('categoria', sql.NVarChar(60), 'ABARROTES')
      .input('producto_codigo', sql.NVarChar(40), null)
      .input('tipo', sql.VarChar(20), 'PORCENTAJE')
      .input('parametros_json', sql.NVarChar(sql.MAX), '{"percentage":"20.00"}')
      .input('vigente_desde', sql.Date, new Date('2026-01-01T00:00:00Z'))
      .input('vigente_hasta', sql.Date, new Date('2026-12-31T00:00:00Z'))
      .input('activo', sql.Bit, true)
      .input('usuario', sql.NVarChar(80), 'editor-1')
      .execute('dbo.sp_promocion_actualizar');

    expect(updated.recordset[0].nombre).toBe('Actualizado Editor 1');
    expect(Buffer.compare(updated.recordset[0].version, v1)).not.toBe(0);

    // Editor 2 intenta actualizar con token obsoleto v1 -> debe fallar (50003)
    await expect(
      runtimePool
        .request()
        .input('id', sql.Int, row.id)
        .input('expected_version', sql.Binary(8), v1)
        .input('codigo', sql.NVarChar(40), 'CONC-TEST-01')
        .input('nombre', sql.NVarChar(120), 'Sobrescritura Editor 2')
        .input('categoria', sql.NVarChar(60), 'ABARROTES')
        .input('producto_codigo', sql.NVarChar(40), null)
        .input('tipo', sql.VarChar(20), 'PORCENTAJE')
        .input('parametros_json', sql.NVarChar(sql.MAX), '{"percentage":"30.00"}')
        .input('vigente_desde', sql.Date, new Date('2026-01-01T00:00:00Z'))
        .input('vigente_hasta', sql.Date, new Date('2026-12-31T00:00:00Z'))
        .input('activo', sql.Bit, true)
        .input('usuario', sql.NVarChar(80), 'editor-2')
        .execute('dbo.sp_promocion_actualizar'),
    ).rejects.toThrow(/Conflicto de concurrencia/);

    // Verificar que el dato sigue siendo del Editor 1 y solo hay 2 registros de historial (CREAR + ACTUALIZAR)
    const verify = await runtimePool
      .request()
      .input('id', sql.Int, row.id)
      .query(`
        SELECT nombre, CONVERT(VARCHAR(18), CAST(version AS BINARY(8)), 1) AS version_hex FROM dbo.promocion WHERE id = @id;
        SELECT operacion, valores_anteriores, valores_nuevos FROM dbo.promocion_historial WHERE promocion_id = @id ORDER BY id ASC;
      `);
    expect(verify.recordsets[0][0].nombre).toBe('Actualizado Editor 1');
    expect(verify.recordsets[0][0].version_hex).toBe(updated.recordset[0].version_hex);
    expect(verify.recordsets[1]).toHaveLength(2);

    const updateHist = verify.recordsets[1][1];
    expect(updateHist.operacion).toBe('ACTUALIZAR');
    const prevSnap = JSON.parse(updateHist.valores_anteriores);
    const nextSnap = JSON.parse(updateHist.valores_nuevos);
    expect(prevSnap.version).toBe(row.version_hex);
    expect(nextSnap.version).toBe(updated.recordset[0].version_hex);
    expect(prevSnap.nombre).toBe('Inicial');
    expect(nextSnap.nombre).toBe('Actualizado Editor 1');
  });

  it('concurrencia real con conexiones independientes: dos UPDATE simultáneos con el mismo rowversion', async () => {
    const created = await runtimePool
      .request()
      .input('codigo', sql.NVarChar(40), 'RACE-UPD-01')
      .input('nombre', sql.NVarChar(120), 'Base')
      .input('categoria', sql.NVarChar(60), 'ABARROTES')
      .input('producto_codigo', sql.NVarChar(40), null)
      .input('tipo', sql.VarChar(20), 'PORCENTAJE')
      .input('parametros_json', sql.NVarChar(sql.MAX), '{"percentage":"10.00"}')
      .input('vigente_desde', sql.Date, new Date('2026-01-01T00:00:00Z'))
      .input('vigente_hasta', sql.Date, new Date('2026-12-31T00:00:00Z'))
      .input('activo', sql.Bit, true)
      .input('usuario', sql.NVarChar(80), 'race-setup')
      .execute('dbo.sp_promocion_crear');

    const row = created.recordset[0];
    const poolA = await new sql.ConnectionPool({
      server: HOST,
      port: PORT,
      user: RUNTIME_USER,
      password: RUNTIME_PASSWORD,
      database: TEST_DB,
      pool: { max: 1, min: 1 },
      options: { encrypt: true, trustServerCertificate: true },
    }).connect();
    const poolB = await new sql.ConnectionPool({
      server: HOST,
      port: PORT,
      user: RUNTIME_USER,
      password: RUNTIME_PASSWORD,
      database: TEST_DB,
      pool: { max: 1, min: 1 },
      options: { encrypt: true, trustServerCertificate: true },
    }).connect();

    try {
      const results = await Promise.allSettled([
        poolA
          .request()
          .input('id', sql.Int, row.id)
          .input('expected_version', sql.Binary(8), row.version)
          .input('codigo', sql.NVarChar(40), 'RACE-UPD-01')
          .input('nombre', sql.NVarChar(120), 'Ganador A')
          .input('categoria', sql.NVarChar(60), 'ABARROTES')
          .input('producto_codigo', sql.NVarChar(40), null)
          .input('tipo', sql.VarChar(20), 'PORCENTAJE')
          .input('parametros_json', sql.NVarChar(sql.MAX), '{"percentage":"15.00"}')
          .input('vigente_desde', sql.Date, new Date('2026-01-01T00:00:00Z'))
          .input('vigente_hasta', sql.Date, new Date('2026-12-31T00:00:00Z'))
          .input('activo', sql.Bit, true)
          .input('usuario', sql.NVarChar(80), 'editor-A')
          .execute('dbo.sp_promocion_actualizar'),
        poolB
          .request()
          .input('id', sql.Int, row.id)
          .input('expected_version', sql.Binary(8), row.version)
          .input('codigo', sql.NVarChar(40), 'RACE-UPD-01')
          .input('nombre', sql.NVarChar(120), 'Ganador B')
          .input('categoria', sql.NVarChar(60), 'ABARROTES')
          .input('producto_codigo', sql.NVarChar(40), null)
          .input('tipo', sql.VarChar(20), 'PORCENTAJE')
          .input('parametros_json', sql.NVarChar(sql.MAX), '{"percentage":"25.00"}')
          .input('vigente_desde', sql.Date, new Date('2026-01-01T00:00:00Z'))
          .input('vigente_hasta', sql.Date, new Date('2026-12-31T00:00:00Z'))
          .input('activo', sql.Bit, true)
          .input('usuario', sql.NVarChar(80), 'editor-B')
          .execute('dbo.sp_promocion_actualizar'),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(String(rejected[0].reason)).toMatch(/Conflicto de concurrencia/);
    } finally {
      await poolA.close();
      await poolB.close();
    }
  });

  it('fallo de auditoría revierte completamente la mutación de promoción', async () => {
    await saTestPool.request().batch(`
      CREATE TRIGGER dbo.TR_test_fail_audit
      ON dbo.promocion_historial
      AFTER INSERT
      AS
      BEGIN
        THROW 50099, N'Fallo simulado de auditoría', 1;
      END;
    `);

    try {
      await expect(
        runtimePool
          .request()
          .input('codigo', sql.NVarChar(40), 'ROLLBACK-AUDIT-01')
          .input('nombre', sql.NVarChar(120), 'Debe revertirse')
          .input('categoria', sql.NVarChar(60), 'ABARROTES')
          .input('producto_codigo', sql.NVarChar(40), null)
          .input('tipo', sql.VarChar(20), 'PORCENTAJE')
          .input('parametros_json', sql.NVarChar(sql.MAX), '{"percentage":"15.00"}')
          .input('vigente_desde', sql.Date, new Date('2026-01-01T00:00:00Z'))
          .input('vigente_hasta', sql.Date, new Date('2026-12-31T00:00:00Z'))
          .input('activo', sql.Bit, true)
          .input('usuario', sql.NVarChar(80), 'test-runner')
          .execute('dbo.sp_promocion_crear'),
      ).rejects.toThrow(/Fallo simulado de auditoría/);

      const check = await runtimePool
        .request()
        .query(`SELECT COUNT(*) AS cnt FROM dbo.promocion WHERE codigo = N'ROLLBACK-AUDIT-01'`);
      expect(check.recordset[0].cnt).toBe(0);
    } finally {
      await saTestPool.request().batch(`DROP TRIGGER IF EXISTS dbo.TR_test_fail_audit;`);
    }
  });

  it('recálculo: exclusión global, reclamo único, fencing de token y recuperación por heartbeat', async () => {
    const start1 = await runtimePool
      .request()
      .input('iniciado_por', sql.NVarChar(80), 'operador-1')
      .input('productos_total', sql.Int, 100)
      .execute('dbo.sp_recalculo_iniciar');

    expect(start1.recordset[0].conflict).toBe(false);
    const job1Id = start1.recordset[0].id;

    // Segundo inicio mientras PENDIENTE debe devolver conflicto con active_id
    const start2 = await runtimePool
      .request()
      .input('iniciado_por', sql.NVarChar(80), 'operador-2')
      .input('productos_total', sql.Int, 100)
      .execute('dbo.sp_recalculo_iniciar');

    expect(start2.recordset[0].conflict).toBe(true);
    expect(start2.recordset[0].active_id).toBe(job1Id);

    const tokenA = randomUUID();
    const tokenB = randomUUID();

    // Dos reclamos simultáneos: solo uno obtiene el trabajo
    const [claimA, claimB] = await Promise.all([
      runtimePool
        .request()
        .input('worker_token', sql.UniqueIdentifier, tokenA)
        .input('fallo_simulado', sql.Bit, false)
        .input('tick_fallo_objetivo', sql.TinyInt, null)
        .execute('dbo.sp_recalculo_reclamar'),
      runtimePool
        .request()
        .input('worker_token', sql.UniqueIdentifier, tokenB)
        .input('fallo_simulado', sql.Bit, false)
        .input('tick_fallo_objetivo', sql.TinyInt, null)
        .execute('dbo.sp_recalculo_reclamar'),
    ]);

    const claimed = [...claimA.recordset, ...claimB.recordset];
    expect(claimed).toHaveLength(1);
    const ownerToken = claimed[0].worker_token;
    const loserToken = ownerToken.toLowerCase() === tokenA.toLowerCase() ? tokenB : tokenA;

    // Token perdedor no puede actualizar progreso ni finalizar
    const badProgress = await runtimePool
      .request()
      .input('id', sql.Int, job1Id)
      .input('worker_token', sql.UniqueIdentifier, loserToken)
      .input('progreso_porcentual', sql.TinyInt, 50)
      .input('productos_procesados', sql.Int, 50)
      .execute('dbo.sp_recalculo_actualizar_progreso');
    expect(badProgress.recordset[0].rows_affected).toBe(0);

    // Token dueño sí puede avanzar y finalizar; progreso no puede retroceder ni exceder total
    const goodProgress = await runtimePool
      .request()
      .input('id', sql.Int, job1Id)
      .input('worker_token', sql.UniqueIdentifier, ownerToken)
      .input('progreso_porcentual', sql.TinyInt, 50)
      .input('productos_procesados', sql.Int, 50)
      .execute('dbo.sp_recalculo_actualizar_progreso');
    expect(goodProgress.recordset[0].rows_affected).toBe(1);

    await expect(
      runtimePool
        .request()
        .input('id', sql.Int, job1Id)
        .input('worker_token', sql.UniqueIdentifier, ownerToken)
        .input('progreso_porcentual', sql.TinyInt, 40)
        .input('productos_procesados', sql.Int, 50)
        .execute('dbo.sp_recalculo_actualizar_progreso'),
    ).rejects.toThrow(/no puede retroceder/);

    await expect(
      runtimePool
        .request()
        .input('id', sql.Int, job1Id)
        .input('worker_token', sql.UniqueIdentifier, ownerToken)
        .input('progreso_porcentual', sql.TinyInt, 60)
        .input('productos_procesados', sql.Int, 101)
        .execute('dbo.sp_recalculo_actualizar_progreso'),
    ).rejects.toThrow(/exceder productos_total/);

    const finish = await runtimePool
      .request()
      .input('id', sql.Int, job1Id)
      .input('worker_token', sql.UniqueIdentifier, ownerToken)
      .input('estado', sql.VarChar(20), 'OK')
      .input('progreso_porcentual', sql.TinyInt, 100)
      .input('productos_procesados', sql.Int, 100)
      .input('mensaje', sql.NVarChar(400), 'Completado')
      .execute('dbo.sp_recalculo_finalizar');
    expect(finish.recordset[0].rows_affected).toBe(1);

    // Estado terminal OK no puede revertirse ni sobreescribirse
    const revertAttempt = await runtimePool
      .request()
      .input('id', sql.Int, job1Id)
      .input('worker_token', sql.UniqueIdentifier, ownerToken)
      .input('estado', sql.VarChar(20), 'ERROR')
      .input('progreso_porcentual', sql.TinyInt, 50)
      .input('productos_procesados', sql.Int, 50)
      .input('mensaje', sql.NVarChar(400), 'Intento de reversión')
      .execute('dbo.sp_recalculo_finalizar');
    expect(revertAttempt.recordset[0].rows_affected).toBe(0);

    // Recuperación por heartbeat vencido
    const start3 = await runtimePool
      .request()
      .input('iniciado_por', sql.NVarChar(80), 'operador-1')
      .input('productos_total', sql.Int, 100)
      .execute('dbo.sp_recalculo_iniciar');
    const job2Id = start3.recordset[0].id;
    const tokenC = randomUUID();

    await runtimePool
      .request()
      .input('worker_token', sql.UniqueIdentifier, tokenC)
      .input('fallo_simulado', sql.Bit, false)
      .input('tick_fallo_objetivo', sql.TinyInt, null)
      .execute('dbo.sp_recalculo_reclamar');

    await saTestPool
      .request()
      .input('id', sql.Int, job2Id)
      .query(`UPDATE dbo.recalculo_ejecucion SET heartbeat_en = DATEADD(SECOND, -45, SYSUTCDATETIME()) WHERE id = @id`);

    const recovered = await runtimePool
      .request()
      .input('timeout_segundos', sql.Int, 30)
      .execute('dbo.sp_recalculo_recuperar_huerfanos');
    expect(recovered.recordset[0].recovered_count).toBe(1);

    // Token antiguo ya no puede escribir después de recuperado
    const lateWrite = await runtimePool
      .request()
      .input('id', sql.Int, job2Id)
      .input('worker_token', sql.UniqueIdentifier, tokenC)
      .input('progreso_porcentual', sql.TinyInt, 80)
      .input('productos_procesados', sql.Int, 80)
      .execute('dbo.sp_recalculo_actualizar_progreso');
    expect(lateWrite.recordset[0].rows_affected).toBe(0);

    // Dos inicios simultáneos con conexiones independientes: uno crea, otro recibe conflicto
    const pool1 = await new sql.ConnectionPool({
      server: HOST,
      port: PORT,
      user: RUNTIME_USER,
      password: RUNTIME_PASSWORD,
      database: TEST_DB,
      pool: { max: 1, min: 1 },
      options: { encrypt: true, trustServerCertificate: true },
    }).connect();
    const pool2 = await new sql.ConnectionPool({
      server: HOST,
      port: PORT,
      user: RUNTIME_USER,
      password: RUNTIME_PASSWORD,
      database: TEST_DB,
      pool: { max: 1, min: 1 },
      options: { encrypt: true, trustServerCertificate: true },
    }).connect();
    try {
      const [r1, r2] = await Promise.all([
        pool1
          .request()
          .input('iniciado_por', sql.NVarChar(80), 'race-1')
          .input('productos_total', sql.Int, 100)
          .execute('dbo.sp_recalculo_iniciar'),
        pool2
          .request()
          .input('iniciado_por', sql.NVarChar(80), 'race-2')
          .input('productos_total', sql.Int, 100)
          .execute('dbo.sp_recalculo_iniciar'),
      ]);
      const conflicts = [r1.recordset[0].conflict, r2.recordset[0].conflict].sort();
      expect(conflicts).toEqual([false, true]);
    } finally {
      await pool1.close();
      await pool2.close();
    }
  });
});
