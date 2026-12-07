SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- Catálogo ficticio de productos para validar objetivo de promociones (especialmente DOS_POR_UNO).
IF OBJECT_ID(N'dbo.catalogo_producto', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.catalogo_producto (
    codigo NVARCHAR(40) NOT NULL CONSTRAINT PK_catalogo_producto PRIMARY KEY,
    nombre NVARCHAR(120) NOT NULL,
    categoria NVARCHAR(60) NOT NULL,
    precio_referencia DECIMAL(18, 2) NOT NULL
      CONSTRAINT CK_catalogo_producto_precio CHECK (precio_referencia > 0),
    activo BIT NOT NULL CONSTRAINT DF_catalogo_producto_activo DEFAULT (1)
  );
END;
GO

-- Tabla principal de promociones (preserva nombres mínimos obligatorios).
IF OBJECT_ID(N'dbo.promocion', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.promocion (
    id INT IDENTITY(1, 1) NOT NULL CONSTRAINT PK_promocion PRIMARY KEY,
    codigo NVARCHAR(40) NOT NULL CONSTRAINT UQ_promocion_codigo UNIQUE,
    nombre NVARCHAR(120) NOT NULL,
    categoria NVARCHAR(60) NOT NULL,
    producto_codigo NVARCHAR(40) NULL
      CONSTRAINT FK_promocion_catalogo_producto FOREIGN KEY REFERENCES dbo.catalogo_producto(codigo),
    tipo VARCHAR(20) NOT NULL
      CONSTRAINT CK_promocion_tipo CHECK (tipo IN ('PORCENTAJE', 'MONTO_FIJO', 'DOS_POR_UNO', 'PRECIO_ESPECIAL')),
    parametros_json NVARCHAR(MAX) NOT NULL
      CONSTRAINT CK_promocion_parametros_json CHECK (ISJSON(parametros_json) = 1),
    vigente_desde DATE NOT NULL,
    vigente_hasta DATE NOT NULL,
    activo BIT NOT NULL CONSTRAINT DF_promocion_activo DEFAULT (1),
    version ROWVERSION NOT NULL,
    actualizado_por NVARCHAR(80) NOT NULL,
    actualizado_en DATETIME2(3) NOT NULL CONSTRAINT DF_promocion_actualizado_en DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT CK_promocion_vigencia CHECK (vigente_hasta >= vigente_desde)
  );
END;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_promocion_orden' AND object_id = OBJECT_ID(N'dbo.promocion')
)
BEGIN
  CREATE INDEX IX_promocion_orden
    ON dbo.promocion (actualizado_en DESC, id DESC);
END;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_promocion_filtros' AND object_id = OBJECT_ID(N'dbo.promocion')
)
BEGIN
  CREATE INDEX IX_promocion_filtros
    ON dbo.promocion (categoria, tipo, activo, vigente_desde, vigente_hasta);
END;
GO

-- Auditoría transaccional de promociones.
IF OBJECT_ID(N'dbo.promocion_historial', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.promocion_historial (
    id BIGINT IDENTITY(1, 1) NOT NULL CONSTRAINT PK_promocion_historial PRIMARY KEY,
    promocion_id INT NOT NULL
      CONSTRAINT FK_promocion_historial_promocion FOREIGN KEY REFERENCES dbo.promocion(id),
    valores_anteriores NVARCHAR(MAX) NULL
      CONSTRAINT CK_promocion_historial_anteriores_json CHECK (valores_anteriores IS NULL OR ISJSON(valores_anteriores) = 1),
    valores_nuevos NVARCHAR(MAX) NOT NULL
      CONSTRAINT CK_promocion_historial_nuevos_json CHECK (ISJSON(valores_nuevos) = 1),
    usuario NVARCHAR(80) NOT NULL,
    fecha DATETIME2(3) NOT NULL CONSTRAINT DF_promocion_historial_fecha DEFAULT (SYSUTCDATETIME()),
    operacion VARCHAR(20) NOT NULL
      CONSTRAINT CK_promocion_historial_operacion CHECK (operacion IN ('CREAR', 'ACTUALIZAR', 'ACTIVAR', 'DESACTIVAR'))
  );
END;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_promocion_historial_promocion' AND object_id = OBJECT_ID(N'dbo.promocion_historial')
)
BEGIN
  CREATE INDEX IX_promocion_historial_promocion
    ON dbo.promocion_historial (promocion_id, fecha DESC, id DESC);
END;
GO

-- Registro persistido de ejecuciones de recálculo de precios.
IF OBJECT_ID(N'dbo.recalculo_ejecucion', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.recalculo_ejecucion (
    id INT IDENTITY(1, 1) NOT NULL CONSTRAINT PK_recalculo_ejecucion PRIMARY KEY,
    estado VARCHAR(20) NOT NULL
      CONSTRAINT CK_recalculo_ejecucion_estado CHECK (estado IN ('PENDIENTE', 'EN_CURSO', 'OK', 'ERROR')),
    progreso_porcentual TINYINT NOT NULL
      CONSTRAINT DF_recalculo_ejecucion_progreso DEFAULT (0)
      CONSTRAINT CK_recalculo_ejecucion_progreso CHECK (progreso_porcentual BETWEEN 0 AND 100),
    iniciado_por NVARCHAR(80) NOT NULL,
    creado_en DATETIME2(3) NOT NULL CONSTRAINT DF_recalculo_ejecucion_creado_en DEFAULT (SYSUTCDATETIME()),
    inicio DATETIME2(3) NULL,
    fin DATETIME2(3) NULL,
    productos_procesados INT NOT NULL
      CONSTRAINT DF_recalculo_ejecucion_productos_procesados DEFAULT (0)
      CONSTRAINT CK_recalculo_ejecucion_productos_procesados CHECK (productos_procesados >= 0),
    productos_total INT NOT NULL
      CONSTRAINT DF_recalculo_ejecucion_productos_total DEFAULT (0)
      CONSTRAINT CK_recalculo_ejecucion_productos_total CHECK (productos_total >= 0),
    mensaje NVARCHAR(400) NULL,
    worker_token UNIQUEIDENTIFIER NULL,
    heartbeat_en DATETIME2(3) NULL,
    fallo_simulado BIT NOT NULL CONSTRAINT DF_recalculo_ejecucion_fallo_simulado DEFAULT (0),
    tick_fallo_objetivo TINYINT NULL
  );
END;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_recalculo_ejecucion_estado' AND object_id = OBJECT_ID(N'dbo.recalculo_ejecucion')
)
BEGIN
  CREATE INDEX IX_recalculo_ejecucion_estado
    ON dbo.recalculo_ejecucion (estado, id DESC);
END;
GO
