import sql from 'mssql';
import type { PaginatedResult } from '../../contracts/promotions.js';
import type { RecalculationDto, RecalculationStatus } from '../../contracts/recalculations.js';
import {
  DomainError,
  RecalculationConflictError,
  ValidationError,
} from '../../promotions/domain/errors.js';
import type { ListRecalculationsQuery } from '../../promotions/domain/schemas.js';
import type {
  ClaimRecalculationInput,
  ClaimedRecalculation,
  FinishRecalculationInput,
  RecalculationRepository,
  RecalculationWorkerRepository,
  UpdateRecalculationProgressInput,
} from '../../recalculations/application/ports.js';

interface RecalculationSqlRow {
  readonly id: number;
  readonly estado: RecalculationStatus;
  readonly progreso_porcentual: number;
  readonly iniciado_por: string;
  readonly creado_en: Date | string;
  readonly inicio: Date | string | null;
  readonly fin: Date | string | null;
  readonly productos_procesados: number;
  readonly productos_total: number;
  readonly mensaje: string | null;
  readonly heartbeat_en: Date | string | null;
}

interface ClaimedSqlRow {
  readonly id: number;
  readonly estado: RecalculationStatus;
  readonly progreso_porcentual: number;
  readonly iniciado_por: string;
  readonly creado_en: Date | string;
  readonly inicio: Date | string | null;
  readonly productos_procesados: number;
  readonly productos_total: number;
  readonly worker_token: string;
  readonly heartbeat_en: Date | string | null;
  readonly fallo_simulado: boolean | number;
  readonly tick_fallo_objetivo: number | null;
}

interface StartSpRow {
  readonly conflict: boolean | number;
  readonly active_id: number | null;
  readonly id: number | null;
}

function formatSqlDateTime(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return new Date(value).toISOString();
}

function formatOptionalSqlDateTime(value: Date | string | null): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return formatSqlDateTime(value);
}

function mapRecalculationRow(row: RecalculationSqlRow): RecalculationDto {
  return {
    id: row.id,
    status: row.estado,
    progressPercent: Number(row.progreso_porcentual),
    initiatedBy: row.iniciado_por,
    createdAt: formatSqlDateTime(row.creado_en),
    startedAt: formatOptionalSqlDateTime(row.inicio),
    finishedAt: formatOptionalSqlDateTime(row.fin),
    processedProducts: Number(row.productos_procesados),
    totalProducts: Number(row.productos_total),
    message: row.mensaje,
    heartbeatAt: formatOptionalSqlDateTime(row.heartbeat_en),
  };
}

function extractSqlErrorNumber(error: unknown): number | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const maybeRecord = error as {
    number?: unknown;
    originalError?: { info?: { number?: unknown }; number?: unknown };
  };
  if (typeof maybeRecord.number === 'number') {
    return maybeRecord.number;
  }
  if (typeof maybeRecord.originalError?.info?.number === 'number') {
    return maybeRecord.originalError.info.number;
  }
  if (typeof maybeRecord.originalError?.number === 'number') {
    return maybeRecord.originalError.number;
  }
  return null;
}

function mapRecalculationSqlError(error: unknown): never {
  const errNum = extractSqlErrorNumber(error);
  const rawMessage = error instanceof Error ? error.message : 'Error al ejecutar operación SQL.';
  if (errNum === 50001) {
    throw new ValidationError(rawMessage);
  }
  if (errNum === 50006) {
    throw new DomainError(
      'INTERNAL_ERROR',
      503,
      'El servicio de recálculo está temporalmente ocupado. Intente nuevamente.',
    );
  }
  throw new Error('Error interno al operar con la base de datos.');
}

const SELECT_PUBLIC_COLUMNS = `
  id, estado, progreso_porcentual, iniciado_por, creado_en,
  inicio, fin, productos_procesados, productos_total, mensaje, heartbeat_en
`;

export function createSqlRecalculationRepository(
  getPool: () => Promise<sql.ConnectionPool>,
): RecalculationRepository {
  const fetchById = async (id: number): Promise<RecalculationDto | null> => {
    const pool = await getPool();
    try {
      const result = await pool.request().input('id', sql.Int, id).query<RecalculationSqlRow>(`
        SELECT ${SELECT_PUBLIC_COLUMNS}
        FROM dbo.recalculo_ejecucion
        WHERE id = @id;
      `);
      const row = result.recordset[0];
      return row ? mapRecalculationRow(row) : null;
    } catch (error: unknown) {
      return mapRecalculationSqlError(error);
    }
  };

  return {
    async start(initiatedBy: string, totalProducts: number): Promise<RecalculationDto> {
      const pool = await getPool();
      let startRow: StartSpRow | undefined;
      try {
        const result = await pool
          .request()
          .input('iniciado_por', sql.NVarChar(80), initiatedBy)
          .input('productos_total', sql.Int, totalProducts)
          .execute<StartSpRow>('dbo.sp_recalculo_iniciar');
        startRow = result.recordset[0];
      } catch (error: unknown) {
        return mapRecalculationSqlError(error);
      }

      if (!startRow) {
        throw new Error('No se recibió confirmación del inicio de recálculo.');
      }

      if (startRow.conflict === true || startRow.conflict === 1) {
        if (startRow.active_id === null) {
          throw new Error('Conflicto de recálculo sin identificador activo.');
        }
        throw new RecalculationConflictError(startRow.active_id);
      }

      if (startRow.id === null) {
        throw new Error('El registro de recálculo no devolvió un identificador válido.');
      }

      const created = await fetchById(startRow.id);
      if (!created) {
        throw new Error('No se pudo confirmar la lectura del recálculo recién creado.');
      }
      return created;
    },

    getById: fetchById,

    async getActive(): Promise<RecalculationDto | null> {
      const pool = await getPool();
      try {
        const result = await pool.request().query<RecalculationSqlRow>(`
          SELECT TOP 1 ${SELECT_PUBLIC_COLUMNS}
          FROM dbo.recalculo_ejecucion
          WHERE estado IN ('PENDIENTE', 'EN_CURSO')
          ORDER BY id DESC;
        `);
        const row = result.recordset[0];
        return row ? mapRecalculationRow(row) : null;
      } catch (error: unknown) {
        return mapRecalculationSqlError(error);
      }
    },

    async list(query: ListRecalculationsQuery): Promise<PaginatedResult<RecalculationDto>> {
      const pool = await getPool();

      try {
        const result = await pool
          .request()
          .input('q', sql.NVarChar(120), query.q ?? null)
          .input('sortBy', sql.NVarChar(40), query.sortBy ?? null)
          .input('sortDir', sql.NVarChar(4), query.sortDir ?? null)
          .input('page', sql.Int, query.page)
          .input('page_size', sql.Int, query.pageSize)
          .execute('dbo.sp_recalculo_listar');

        const recordsets = result.recordsets as unknown as [
          readonly { readonly total: number }[] | undefined,
          readonly RecalculationSqlRow[] | undefined,
        ];
        const total = recordsets[0]?.[0]?.total ?? 0;
        const rows = recordsets[1] ?? [];
        const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

        return {
          items: rows.map(mapRecalculationRow),
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages,
        };
      } catch (error: unknown) {
        return mapRecalculationSqlError(error);
      }
    },
  };
}

export function createSqlRecalculationWorkerRepository(
  getPool: () => Promise<sql.ConnectionPool>,
): RecalculationWorkerRepository {
  return {
    async recoverOrphans(timeoutSeconds: number): Promise<number> {
      const pool = await getPool();
      const result = await pool
        .request()
        .input('timeout_segundos', sql.Int, timeoutSeconds)
        .execute<{ recovered_count: number }>('dbo.sp_recalculo_recuperar_huerfanos');
      return result.recordset[0]?.recovered_count ?? 0;
    },

    async claimNext(input: ClaimRecalculationInput): Promise<ClaimedRecalculation | null> {
      const pool = await getPool();
      const result = await pool
        .request()
        .input('worker_token', sql.UniqueIdentifier, input.workerToken)
        .input('fallo_simulado', sql.Bit, input.simulatedFailure)
        .input('tick_fallo_objetivo', sql.TinyInt, input.failureTickTarget)
        .execute<ClaimedSqlRow>('dbo.sp_recalculo_reclamar');

      const row = result.recordset[0];
      if (!row) {
        return null;
      }

      return {
        id: row.id,
        status: row.estado,
        progressPercent: Number(row.progreso_porcentual),
        initiatedBy: row.iniciado_por,
        createdAt: formatSqlDateTime(row.creado_en),
        startedAt: formatOptionalSqlDateTime(row.inicio),
        processedProducts: Number(row.productos_procesados),
        totalProducts: Number(row.productos_total),
        workerToken: String(row.worker_token).toUpperCase(),
        heartbeatAt: formatOptionalSqlDateTime(row.heartbeat_en),
        simulatedFailure: Boolean(row.fallo_simulado),
        failureTickTarget:
          row.tick_fallo_objetivo === null ? null : Number(row.tick_fallo_objetivo),
      };
    },

    async updateProgress(input: UpdateRecalculationProgressInput): Promise<number> {
      const pool = await getPool();
      const result = await pool
        .request()
        .input('id', sql.Int, input.id)
        .input('worker_token', sql.UniqueIdentifier, input.workerToken)
        .input('progreso_porcentual', sql.TinyInt, input.progressPercent)
        .input('productos_procesados', sql.Int, input.processedProducts)
        .input('mensaje', sql.NVarChar(400), input.message)
        .execute<{ rows_affected: number }>('dbo.sp_recalculo_actualizar_progreso');
      return result.recordset[0]?.rows_affected ?? 0;
    },

    async finish(input: FinishRecalculationInput): Promise<number> {
      const pool = await getPool();
      const result = await pool
        .request()
        .input('id', sql.Int, input.id)
        .input('worker_token', sql.UniqueIdentifier, input.workerToken)
        .input('estado', sql.VarChar(20), input.status)
        .input('progreso_porcentual', sql.TinyInt, input.progressPercent)
        .input('productos_procesados', sql.Int, input.processedProducts)
        .input('mensaje', sql.NVarChar(400), input.message)
        .execute<{ rows_affected: number }>('dbo.sp_recalculo_finalizar');
      return result.recordset[0]?.rows_affected ?? 0;
    },
  };
}
