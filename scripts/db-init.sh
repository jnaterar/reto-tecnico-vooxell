#!/usr/bin/env bash
set -euo pipefail

SQLCMD="/opt/mssql-tools18/bin/sqlcmd"
HOST="${MSSQL_HOST:-sqlserver}"
TARGET_DB="${MSSQL_DATABASE:-promociones_db}"
RUNTIME_USER="${MSSQL_RUNTIME_USER:-promo_runtime}"

if [[ -z "${MSSQL_SA_PASSWORD:-}" ]]; then
  echo "ERROR: MSSQL_SA_PASSWORD no está definido." >&2
  exit 1
fi

if [[ -z "${MSSQL_RUNTIME_PASSWORD:-}" ]]; then
  echo "ERROR: MSSQL_RUNTIME_PASSWORD no está definido." >&2
  exit 1
fi

export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"

echo "[db-init] Esperando readiness de SQL Server en ${HOST}..."
ready=0
for i in $(seq 1 30); do
  if "$SQLCMD" -S "$HOST" -U sa -C -b -Q "SELECT 1" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done

if [[ "$ready" -ne 1 ]]; then
  echo "ERROR: SQL Server no respondió a tiempo." >&2
  exit 1
fi

echo "[db-init] Asegurando base de datos '${TARGET_DB}' y usuario runtime '${RUNTIME_USER}'..."
"$SQLCMD" -S "$HOST" -U sa -C -b \
  -v TARGET_DB="$TARGET_DB" \
  -v RUNTIME_USER="$RUNTIME_USER" \
  -v RUNTIME_PASSWORD="$MSSQL_RUNTIME_PASSWORD" <<'EOSQL'
IF DB_ID(N'$(TARGET_DB)') IS NULL
BEGIN
  DECLARE @createDbSql NVARCHAR(MAX) = N'CREATE DATABASE ' + QUOTENAME(N'$(TARGET_DB)');
  EXEC sp_executesql @createDbSql;
END;
GO

IF SUSER_ID(N'$(RUNTIME_USER)') IS NULL
BEGIN
  DECLARE @createLoginSql NVARCHAR(MAX) =
    N'CREATE LOGIN ' + QUOTENAME(N'$(RUNTIME_USER)') +
    N' WITH PASSWORD = ' + QUOTENAME(N'$(RUNTIME_PASSWORD)', '''') +
    N', CHECK_POLICY = ON, CHECK_EXPIRATION = OFF, DEFAULT_DATABASE = ' + QUOTENAME(N'$(TARGET_DB)');
  EXEC sp_executesql @createLoginSql;
END
ELSE
BEGIN
  DECLARE @alterLoginSql NVARCHAR(MAX) =
    N'ALTER LOGIN ' + QUOTENAME(N'$(RUNTIME_USER)') +
    N' WITH PASSWORD = ' + QUOTENAME(N'$(RUNTIME_PASSWORD)', '''') +
    N', DEFAULT_DATABASE = ' + QUOTENAME(N'$(TARGET_DB)');
  EXEC sp_executesql @alterLoginSql;
END;
GO
EOSQL

"$SQLCMD" -S "$HOST" -U sa -C -b -d "$TARGET_DB" \
  -v RUNTIME_USER="$RUNTIME_USER" <<'EOSQL'
IF DATABASE_PRINCIPAL_ID(N'$(RUNTIME_USER)') IS NULL
BEGIN
  DECLARE @createUserSql NVARCHAR(MAX) =
    N'CREATE USER ' + QUOTENAME(N'$(RUNTIME_USER)') +
    N' FOR LOGIN ' + QUOTENAME(N'$(RUNTIME_USER)') +
    N' WITH DEFAULT_SCHEMA = dbo';
  EXEC sp_executesql @createUserSql;
END;
GO
EOSQL

echo "[db-init] Ejecutando scripts ordenados en '${TARGET_DB}'..."
"$SQLCMD" -S "$HOST" -U sa -C -b -d "$TARGET_DB" -i /sql/001-schema.sql
"$SQLCMD" -S "$HOST" -U sa -C -b -d "$TARGET_DB" -i /sql/002-procedures.sql
"$SQLCMD" -S "$HOST" -U sa -C -b -d "$TARGET_DB" -i /sql/003-seed.sql
"$SQLCMD" -S "$HOST" -U sa -C -b -d "$TARGET_DB" -v RUNTIME_USER="$RUNTIME_USER" -i /sql/004-permissions.sql

echo "[db-init] Inicialización completada con éxito."
