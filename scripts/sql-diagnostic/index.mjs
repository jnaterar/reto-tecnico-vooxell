import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sql from 'mssql';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../.env');

if (typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const password = process.env.MSSQL_SA_PASSWORD;
if (!password) {
  console.error('Error: MSSQL_SA_PASSWORD no está definido en el entorno ni en .env.');
  process.exit(1);
}

const host = process.env.MSSQL_HOST || '127.0.0.1';
const port = Number.parseInt(process.env.MSSQL_PORT || '1433', 10);
const database = process.env.MSSQL_DATABASE || 'master';

// Solo para diagnóstico local de etapa 1; trustServerCertificate=true no debe usarse en QA/producción.
// En Node.js / mssql v11, TLS SNI no admite una IP literal en servername; localhost resuelve a loopback.
const effectiveServer = host === '127.0.0.1' ? 'localhost' : host;
const config = {
  server: effectiveServer,
  port,
  user: 'sa',
  password,
  database,
  options: {
    encrypt: true,
    trustServerCertificate: true,
  },
  connectionTimeout: 10000,
  requestTimeout: 10000,
};

let pool;
try {
  pool = await sql.connect(config);

  const infoResult = await pool.request().query(`
    SELECT
      1 AS ok,
      CAST(SERVERPROPERTY('ProductVersion') AS NVARCHAR(128)) AS productVersion,
      CAST(SERVERPROPERTY('ProductLevel') AS NVARCHAR(128)) AS productLevel,
      CAST(SERVERPROPERTY('Edition') AS NVARCHAR(128)) AS edition,
      DB_NAME() AS currentDatabase,
      SYSUTCDATETIME() AS utcNow
  `);

  const row = infoResult.recordset[0];
  console.log('Conexión Node -> SQL Server exitosa:', {
    host,
    port,
    database: row.currentDatabase,
    ok: row.ok,
    productVersion: row.productVersion,
    productLevel: row.productLevel,
    edition: row.edition,
    utcNow: row.utcNow,
  });

  // Prueba de escritura/lectura reversible en tabla temporal dentro de transacción con ROLLBACK garantizado.
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const req = new sql.Request(transaction);
    const txResult = await req
      .input('label', sql.NVarChar(50), 'diagnostico-etapa-1')
      .query(`
        CREATE TABLE #diag_tx_check (
          id INT NOT NULL PRIMARY KEY,
          label NVARCHAR(50) NOT NULL
        );
        INSERT INTO #diag_tx_check (id, label) VALUES (1, @label);
        SELECT id, label FROM #diag_tx_check;
      `);

    console.log('Lectura/escritura dentro de transacción:', txResult.recordset[0]);
  } finally {
    await transaction.rollback();
    console.log('Transacción revertida (ROLLBACK) correctamente.');
  }
} catch (error) {
  console.error('Fallo en diagnóstico Node -> SQL Server:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  if (pool) {
    await pool.close();
  }
}
