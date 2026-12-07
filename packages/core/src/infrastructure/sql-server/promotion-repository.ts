import sql from 'mssql';
import type {
  CatalogProductDto,
  PaginatedResult,
  PromotionDto,
  PromotionHistoryEntryDto,
  PromotionParameters,
} from '../../contracts/promotions.js';
import type { PromotionRepository } from '../../promotions/application/ports.js';
import {
  DuplicatePromotionCodeError,
  PromotionNotFoundError,
  ValidationError,
  VersionConflictError,
} from '../../promotions/domain/errors.js';
import type {
  CreatePromotionInput,
  ListPromotionHistoryQuery,
  ListPromotionsQuery,
  PromotionOperation,
  PromotionType,
  PromotionValidityStatus,
  UpdatePromotionInput,
} from '../../promotions/domain/schemas.js';

interface PromotionSqlRow {
  readonly id: number;
  readonly codigo: string;
  readonly nombre: string;
  readonly categoria: string;
  readonly producto_codigo: string | null;
  readonly tipo: PromotionType;
  readonly parametros_json: string;
  readonly vigente_desde: Date | string;
  readonly vigente_hasta: Date | string;
  readonly activo: boolean;
  readonly version_hex: string;
  readonly actualizado_por: string;
  readonly actualizado_en: Date | string;
}

interface HistorySqlRow {
  readonly id: number | string;
  readonly promocion_id: number;
  readonly operacion: PromotionOperation;
  readonly valores_anteriores: string | null;
  readonly valores_nuevos: string;
  readonly usuario: string;
  readonly fecha: Date | string;
}

interface CatalogSqlRow {
  readonly codigo: string;
  readonly nombre: string;
  readonly categoria: string;
  readonly precio_referencia: string;
  readonly activo: boolean;
}

function formatSqlDate(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function formatSqlDateTime(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return new Date(value).toISOString();
}

function computeValidityStatus(
  validFrom: string,
  validTo: string,
  todayLima: string,
): PromotionValidityStatus {
  if (validFrom > todayLima) {
    return 'FUTURA';
  }
  if (validTo < todayLima) {
    return 'VENCIDA';
  }
  return 'VIGENTE';
}

function parseParameters(type: PromotionType, rawJson: string): PromotionParameters {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  switch (type) {
    case 'PORCENTAJE':
      return {
        type: 'PORCENTAJE',
        percentage: String(parsed.percentage),
        ...(parsed.capAmount !== undefined
          ? { capAmount: parsed.capAmount === null ? null : String(parsed.capAmount) }
          : {}),
      };
    case 'MONTO_FIJO':
      return {
        type: 'MONTO_FIJO',
        amount: String(parsed.amount),
        minimumPurchase: String(parsed.minimumPurchase),
      };
    case 'DOS_POR_UNO':
      return {
        type: 'DOS_POR_UNO',
        productCode: String(parsed.productCode),
      };
    case 'PRECIO_ESPECIAL':
      return {
        type: 'PRECIO_ESPECIAL',
        price: String(parsed.price),
      };
  }
}

function mapPromotionRow(row: PromotionSqlRow, todayLima: string): PromotionDto {
  const validFrom = formatSqlDate(row.vigente_desde);
  const validTo = formatSqlDate(row.vigente_hasta);
  return {
    id: row.id,
    code: row.codigo,
    name: row.nombre,
    category: row.categoria,
    productCode: row.producto_codigo,
    type: row.tipo,
    parameters: parseParameters(row.tipo, row.parametros_json),
    validFrom,
    validTo,
    isActive: Boolean(row.activo),
    version: row.version_hex.toUpperCase().replace(/^0X/, '0x'),
    updatedBy: row.actualizado_por,
    updatedAt: formatSqlDateTime(row.actualizado_en),
    validityStatus: computeValidityStatus(validFrom, validTo, todayLima),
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

function mapSqlDomainError(error: unknown): never {
  const errNum = extractSqlErrorNumber(error);
  const rawMessage = error instanceof Error ? error.message : 'Error al ejecutar operación SQL.';
  switch (errNum) {
    case 50001:
      throw new ValidationError(rawMessage);
    case 50002:
      throw new DuplicatePromotionCodeError();
    case 50003:
      throw new VersionConflictError();
    case 50004:
      throw new PromotionNotFoundError();
    default:
      throw new Error('Error interno al operar con la base de datos.');
  }
}

function toUtcSqlDate(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function serializeParametersForSql(input: CreatePromotionInput | UpdatePromotionInput): string {
  switch (input.type) {
    case 'PORCENTAJE': {
      const payload: Record<string, string> = {
        percentage: input.parameters.percentage,
      };
      if (input.parameters.capAmount !== undefined && input.parameters.capAmount !== null) {
        payload.capAmount = input.parameters.capAmount;
      }
      return JSON.stringify(payload);
    }
    case 'MONTO_FIJO':
      return JSON.stringify({
        amount: input.parameters.amount,
        minimumPurchase: input.parameters.minimumPurchase,
      });
    case 'DOS_POR_UNO':
      return JSON.stringify({
        productCode: input.parameters.productCode.trim().toUpperCase(),
      });
    case 'PRECIO_ESPECIAL':
      return JSON.stringify({
        price: input.parameters.price,
      });
  }
}

export function createSqlPromotionRepository(
  getPool: () => Promise<sql.ConnectionPool>,
): PromotionRepository {
  return {
    async list(
      filters: ListPromotionsQuery,
      todayLima: string,
    ): Promise<PaginatedResult<PromotionDto>> {
      const pool = await getPool();

      try {
        const result = await pool
          .request()
          .input('categoria', sql.NVarChar(60), filters.category ?? null)
          .input('tipo', sql.VarChar(20), filters.type ?? null)
          .input(
            'activo',
            sql.Bit,
            filters.status === undefined ? null : filters.status === 'ACTIVA',
          )
          .input('vigencia', sql.VarChar(10), filters.validity ?? null)
          .input('hoy_lima', sql.Date, filters.validity ? toUtcSqlDate(todayLima) : null)
          .input('q', sql.NVarChar(120), filters.q ?? null)
          .input('sortBy', sql.NVarChar(40), filters.sortBy ?? null)
          .input('sortDir', sql.NVarChar(4), filters.sortDir ?? null)
          .input('page', sql.Int, filters.page)
          .input('page_size', sql.Int, filters.pageSize)
          .execute('dbo.sp_promocion_listar');

        const recordsets = result.recordsets as unknown as [
          readonly { readonly total: number }[] | undefined,
          readonly PromotionSqlRow[] | undefined,
        ];
        const total = recordsets[0]?.[0]?.total ?? 0;
        const rows = recordsets[1] ?? [];
        const totalPages = total === 0 ? 0 : Math.ceil(total / filters.pageSize);

        return {
          items: rows.map((row) => mapPromotionRow(row, todayLima)),
          page: filters.page,
          pageSize: filters.pageSize,
          total,
          totalPages,
        };
      } catch (error: unknown) {
        return mapSqlDomainError(error);
      }
    },

    async getById(id: number, todayLima: string): Promise<PromotionDto | null> {
      const pool = await getPool();
      try {
        const result = await pool.request().input('id', sql.Int, id).query<PromotionSqlRow>(`
            SELECT
              id, codigo, nombre, categoria, producto_codigo, tipo,
              parametros_json, vigente_desde, vigente_hasta, activo,
              CONVERT(VARCHAR(18), CAST(version AS BINARY(8)), 1) AS version_hex,
              actualizado_por, actualizado_en
            FROM dbo.promocion
            WHERE id = @id;
          `);

        const row = result.recordset[0];
        return row ? mapPromotionRow(row, todayLima) : null;
      } catch (error: unknown) {
        return mapSqlDomainError(error);
      }
    },

    async create(
      input: CreatePromotionInput,
      actor: string,
      todayLima: string,
    ): Promise<PromotionDto> {
      const pool = await getPool();
      try {
        const result = await pool
          .request()
          .input('codigo', sql.NVarChar(40), input.code)
          .input('nombre', sql.NVarChar(120), input.name)
          .input('categoria', sql.NVarChar(60), input.category)
          .input('producto_codigo', sql.NVarChar(40), input.productCode)
          .input('tipo', sql.VarChar(20), input.type)
          .input('parametros_json', sql.NVarChar(sql.MAX), serializeParametersForSql(input))
          .input('vigente_desde', sql.Date, toUtcSqlDate(input.validFrom))
          .input('vigente_hasta', sql.Date, toUtcSqlDate(input.validTo))
          .input('activo', sql.Bit, input.isActive)
          .input('usuario', sql.NVarChar(80), actor)
          .execute<PromotionSqlRow>('dbo.sp_promocion_crear');

        const created = result.recordset[0];
        if (!created) {
          throw new Error('No se recibió el registro creado desde SQL Server.');
        }
        return mapPromotionRow(created, todayLima);
      } catch (error: unknown) {
        return mapSqlDomainError(error);
      }
    },

    async update(
      id: number,
      input: UpdatePromotionInput,
      actor: string,
      todayLima: string,
    ): Promise<PromotionDto> {
      const pool = await getPool();
      const expectedVersionBuffer = Buffer.from(input.expectedVersion.slice(2), 'hex');
      try {
        const result = await pool
          .request()
          .input('id', sql.Int, id)
          .input('expected_version', sql.Binary, expectedVersionBuffer)
          .input('codigo', sql.NVarChar(40), input.code)
          .input('nombre', sql.NVarChar(120), input.name)
          .input('categoria', sql.NVarChar(60), input.category)
          .input('producto_codigo', sql.NVarChar(40), input.productCode)
          .input('tipo', sql.VarChar(20), input.type)
          .input('parametros_json', sql.NVarChar(sql.MAX), serializeParametersForSql(input))
          .input('vigente_desde', sql.Date, toUtcSqlDate(input.validFrom))
          .input('vigente_hasta', sql.Date, toUtcSqlDate(input.validTo))
          .input('activo', sql.Bit, input.isActive)
          .input('usuario', sql.NVarChar(80), actor)
          .execute<PromotionSqlRow>('dbo.sp_promocion_actualizar');

        const updated = result.recordset[0];
        if (!updated) {
          throw new Error('No se recibió el registro actualizado desde SQL Server.');
        }
        return mapPromotionRow(updated, todayLima);
      } catch (error: unknown) {
        return mapSqlDomainError(error);
      }
    },

    async listHistory(
      promotionId: number,
      query: ListPromotionHistoryQuery,
    ): Promise<PaginatedResult<PromotionHistoryEntryDto>> {
      const pool = await getPool();

      try {
        const result = await pool
          .request()
          .input('promocion_id', sql.Int, promotionId)
          .input('q', sql.NVarChar(120), query.q ?? null)
          .input('sortBy', sql.NVarChar(40), query.sortBy ?? null)
          .input('sortDir', sql.NVarChar(4), query.sortDir ?? null)
          .input('page', sql.Int, query.page)
          .input('page_size', sql.Int, query.pageSize)
          .execute('dbo.sp_promocion_historial_listar');

        const recordsets = result.recordsets as unknown as [
          readonly { readonly total: number }[] | undefined,
          readonly HistorySqlRow[] | undefined,
        ];
        const total = recordsets[0]?.[0]?.total ?? 0;
        const rows = recordsets[1] ?? [];
        const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

        return {
          items: rows.map((row) => ({
            id: Number(row.id),
            promotionId: row.promocion_id,
            operation: row.operacion,
            previousValues: row.valores_anteriores
              ? (JSON.parse(row.valores_anteriores) as Record<string, unknown>)
              : null,
            newValues: JSON.parse(row.valores_nuevos) as Record<string, unknown>,
            user: row.usuario,
            occurredAt: formatSqlDateTime(row.fecha),
          })),
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages,
        };
      } catch (error: unknown) {
        return mapSqlDomainError(error);
      }
    },

    async listCatalogProducts(): Promise<readonly CatalogProductDto[]> {
      const pool = await getPool();
      try {
        const result = await pool.request().query<CatalogSqlRow>(`
          SELECT
            codigo,
            nombre,
            categoria,
            CAST(precio_referencia AS VARCHAR(24)) AS precio_referencia,
            activo
          FROM dbo.catalogo_producto
          WHERE activo = 1
          ORDER BY categoria ASC, nombre ASC;
        `);

        return result.recordset.map((row) => ({
          code: row.codigo,
          name: row.nombre,
          category: row.categoria,
          referencePrice: row.precio_referencia,
          isActive: Boolean(row.activo),
        }));
      } catch (error: unknown) {
        return mapSqlDomainError(error);
      }
    },
  };
}
