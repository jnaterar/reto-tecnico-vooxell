SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- Validación estricta de cadena decimal canónica sobre el valor original:
-- ^(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?$ sin redondeo silencioso ni notación científica.
CREATE OR ALTER PROCEDURE dbo.sp_validar_decimal_canonico
  @raw NVARCHAR(100),
  @campo NVARCHAR(60),
  @valor DECIMAL(18, 2) OUTPUT
AS
BEGIN
  SET NOCOUNT ON;

  IF @raw IS NULL OR LEN(@raw) = 0 OR LEN(@raw) > 18
    THROW 50001, N'Valor decimal vacío o fuera de longitud permitida.', 1;

  IF PATINDEX(N'%[^0-9.]%', @raw) > 0
    THROW 50001, N'Formato decimal inválido: solo se permiten dígitos y punto decimal.', 1;

  DECLARE @dotPos INT = CHARINDEX(N'.', @raw);
  DECLARE @intPart NVARCHAR(100);
  DECLARE @fracPart NVARCHAR(100);

  IF @dotPos = 0
  BEGIN
    SET @intPart = @raw;
    SET @fracPart = N'';
  END
  ELSE
  BEGIN
    IF CHARINDEX(N'.', @raw, @dotPos + 1) > 0
      THROW 50001, N'Formato decimal inválido: múltiples puntos decimales.', 1;

    SET @intPart = LEFT(@raw, @dotPos - 1);
    SET @fracPart = SUBSTRING(@raw, @dotPos + 1, 100);

    IF LEN(@fracPart) < 1 OR LEN(@fracPart) > 2
      THROW 50001, N'Formato decimal inválido: se admiten como máximo 2 decimales.', 1;
  END;

  IF LEN(@intPart) < 1 OR LEN(@intPart) > 15
    THROW 50001, N'Formato decimal inválido: parte entera fuera de rango (1 a 15 dígitos).', 1;

  IF LEN(@intPart) > 1 AND LEFT(@intPart, 1) = N'0'
    THROW 50001, N'Formato decimal inválido: ceros a la izquierda no permitidos.', 1;

  SET @valor = TRY_CAST(@raw AS DECIMAL(18, 2));
  IF @valor IS NULL
    THROW 50001, N'Valor decimal fuera de rango para DECIMAL(18,2).', 1;
END;
GO

-- Validación semántica de reglas de negocio y parámetros JSON de promociones.
CREATE OR ALTER PROCEDURE dbo.sp_promocion_validar_reglas
  @codigo NVARCHAR(40),
  @nombre NVARCHAR(120),
  @categoria NVARCHAR(60),
  @producto_codigo NVARCHAR(40),
  @tipo VARCHAR(20),
  @parametros_json NVARCHAR(MAX),
  @vigente_desde DATE,
  @vigente_hasta DATE,
  @usuario NVARCHAR(80)
AS
BEGIN
  SET NOCOUNT ON;

  DECLARE @codigoNorm NVARCHAR(40) = UPPER(LTRIM(RTRIM(COALESCE(@codigo, N''))));
  DECLARE @nombreNorm NVARCHAR(120) = LTRIM(RTRIM(COALESCE(@nombre, N'')));
  DECLARE @categoriaNorm NVARCHAR(60) = UPPER(LTRIM(RTRIM(COALESCE(@categoria, N''))));
  DECLARE @productoNorm NVARCHAR(40) = NULLIF(UPPER(LTRIM(RTRIM(COALESCE(@producto_codigo, N'')))), N'');
  DECLARE @usuarioNorm NVARCHAR(80) = LTRIM(RTRIM(COALESCE(@usuario, N'')));

  IF @codigoNorm = N''
    THROW 50001, N'El código de la promoción es obligatorio.', 1;

  IF @nombreNorm = N''
    THROW 50001, N'El nombre de la promoción es obligatorio.', 1;

  IF @categoriaNorm = N''
    THROW 50001, N'La categoría es obligatoria.', 1;

  IF @usuarioNorm = N''
    THROW 50001, N'El usuario de auditoría es obligatorio.', 1;

  IF @vigente_desde IS NULL OR @vigente_hasta IS NULL
    THROW 50001, N'Las fechas vigente_desde y vigente_hasta son obligatorias.', 1;

  IF @vigente_hasta < @vigente_desde
    THROW 50001, N'La fecha vigente_hasta no puede ser anterior a vigente_desde.', 1;

  IF @tipo NOT IN ('PORCENTAJE', 'MONTO_FIJO', 'DOS_POR_UNO', 'PRECIO_ESPECIAL')
    THROW 50001, N'El tipo de promoción no es válido.', 1;

  IF @parametros_json IS NULL OR ISJSON(@parametros_json) <> 1
    THROW 50001, N'Los parámetros de la promoción deben ser JSON válido.', 1;

  IF LEFT(LTRIM(@parametros_json), 1) <> N'{'
    THROW 50001, N'Los parámetros de la promoción deben ser un objeto JSON.', 1;

  IF EXISTS (
    SELECT [key]
    FROM OPENJSON(@parametros_json)
    GROUP BY [key]
    HAVING COUNT(*) > 1
  )
    THROW 50001, N'Los parámetros JSON no pueden contener claves duplicadas.', 1;

  IF @productoNorm IS NOT NULL
  BEGIN
    IF NOT EXISTS (
      SELECT 1
      FROM dbo.catalogo_producto
      WHERE codigo = @productoNorm
        AND activo = 1
        AND UPPER(categoria) = @categoriaNorm
    )
      THROW 50001, N'El producto objetivo no existe en el catálogo activo para la categoría indicada.', 1;
  END;

  DECLARE @jsonEntries TABLE (
    [key] NVARCHAR(4000) NOT NULL,
    [value] NVARCHAR(MAX) NULL,
    [type] TINYINT NOT NULL
  );

  INSERT INTO @jsonEntries ([key], [value], [type])
  SELECT [key], [value], [type]
  FROM OPENJSON(@parametros_json);

  IF @tipo = 'PORCENTAJE'
  BEGIN
    DECLARE @pctRaw NVARCHAR(100) = NULL;
    DECLARE @pctType TINYINT = NULL;
    DECLARE @pctVal DECIMAL(18, 2) = NULL;

    SELECT @pctRaw = [value], @pctType = [type]
    FROM @jsonEntries WHERE [key] = N'percentage';

    IF @pctType IS NULL OR @pctType <> 1
      THROW 50001, N'Para PORCENTAJE, percentage es obligatorio como cadena decimal canónica.', 1;

    EXEC dbo.sp_validar_decimal_canonico @raw = @pctRaw, @campo = N'percentage', @valor = @pctVal OUTPUT;

    IF @pctVal < 1.00 OR @pctVal > 90.00
      THROW 50001, N'Para PORCENTAJE, percentage debe estar entre 1 y 90.', 1;

    DECLARE @capRaw NVARCHAR(100) = NULL;
    DECLARE @capType TINYINT = NULL;
    DECLARE @capVal DECIMAL(18, 2) = NULL;

    SELECT @capRaw = [value], @capType = [type]
    FROM @jsonEntries WHERE [key] = N'capAmount';

    IF @capType IS NOT NULL AND @capType <> 0
    BEGIN
      IF @capType <> 1
        THROW 50001, N'Para PORCENTAJE, capAmount debe ser cadena decimal canónica.', 1;

      EXEC dbo.sp_validar_decimal_canonico @raw = @capRaw, @campo = N'capAmount', @valor = @capVal OUTPUT;

      IF @capVal <= 0.00
        THROW 50001, N'Para PORCENTAJE, capAmount opcional debe ser mayor que 0.', 1;
    END;
  END
  ELSE IF @tipo = 'MONTO_FIJO'
  BEGIN
    DECLARE @amtRaw NVARCHAR(100) = NULL;
    DECLARE @amtType TINYINT = NULL;
    DECLARE @amtVal DECIMAL(18, 2) = NULL;

    SELECT @amtRaw = [value], @amtType = [type]
    FROM @jsonEntries WHERE [key] = N'amount';

    IF @amtType IS NULL OR @amtType <> 1
      THROW 50001, N'Para MONTO_FIJO, amount es obligatorio como cadena decimal canónica.', 1;

    EXEC dbo.sp_validar_decimal_canonico @raw = @amtRaw, @campo = N'amount', @valor = @amtVal OUTPUT;

    IF @amtVal <= 0.00
      THROW 50001, N'Para MONTO_FIJO, amount debe ser mayor que 0.', 1;

    DECLARE @minRaw NVARCHAR(100) = NULL;
    DECLARE @minType TINYINT = NULL;
    DECLARE @minVal DECIMAL(18, 2) = NULL;

    SELECT @minRaw = [value], @minType = [type]
    FROM @jsonEntries WHERE [key] = N'minimumPurchase';

    IF @minType IS NULL OR @minType <> 1
      THROW 50001, N'Para MONTO_FIJO, minimumPurchase es obligatorio como cadena decimal canónica.', 1;

    EXEC dbo.sp_validar_decimal_canonico @raw = @minRaw, @campo = N'minimumPurchase', @valor = @minVal OUTPUT;

    IF @minVal < 0.00
      THROW 50001, N'Para MONTO_FIJO, minimumPurchase debe ser mayor o igual a 0.', 1;
  END
  ELSE IF @tipo = 'DOS_POR_UNO'
  BEGIN
    DECLARE @prodType TINYINT = NULL;
    DECLARE @prodRaw NVARCHAR(100) = NULL;

    SELECT @prodRaw = [value], @prodType = [type]
    FROM @jsonEntries WHERE [key] = N'productCode';

    IF @prodType IS NULL OR @prodType <> 1
      THROW 50001, N'Para DOS_POR_UNO, productCode es obligatorio como cadena.', 1;

    DECLARE @prodParam NVARCHAR(40) = UPPER(LTRIM(RTRIM(COALESCE(@prodRaw, N''))));
    IF @prodParam = N''
      THROW 50001, N'Para DOS_POR_UNO, productCode es obligatorio.', 1;

    IF @productoNorm IS NULL OR @productoNorm <> @prodParam
      THROW 50001, N'Para DOS_POR_UNO, producto_codigo debe coincidir con $.productCode.', 1;
  END
  ELSE IF @tipo = 'PRECIO_ESPECIAL'
  BEGIN
    DECLARE @priceRaw NVARCHAR(100) = NULL;
    DECLARE @priceType TINYINT = NULL;
    DECLARE @priceVal DECIMAL(18, 2) = NULL;

    SELECT @priceRaw = [value], @priceType = [type]
    FROM @jsonEntries WHERE [key] = N'price';

    IF @priceType IS NULL OR @priceType <> 1
      THROW 50001, N'Para PRECIO_ESPECIAL, price es obligatorio como cadena decimal canónica.', 1;

    EXEC dbo.sp_validar_decimal_canonico @raw = @priceRaw, @campo = N'price', @valor = @priceVal OUTPUT;

    IF @priceVal <= 0.00
      THROW 50001, N'Para PRECIO_ESPECIAL, price debe ser mayor que 0.', 1;
  END;
END;
GO

-- Creación transaccional de promoción + auditoría en promocion_historial.
CREATE OR ALTER PROCEDURE dbo.sp_promocion_crear
  @codigo NVARCHAR(40),
  @nombre NVARCHAR(120),
  @categoria NVARCHAR(60),
  @producto_codigo NVARCHAR(40) = NULL,
  @tipo VARCHAR(20),
  @parametros_json NVARCHAR(MAX),
  @vigente_desde DATE,
  @vigente_hasta DATE,
  @activo BIT = 1,
  @usuario NVARCHAR(80)
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  DECLARE @codigoNorm NVARCHAR(40) = UPPER(LTRIM(RTRIM(COALESCE(@codigo, N''))));
  DECLARE @nombreNorm NVARCHAR(120) = LTRIM(RTRIM(COALESCE(@nombre, N'')));
  DECLARE @categoriaNorm NVARCHAR(60) = UPPER(LTRIM(RTRIM(COALESCE(@categoria, N''))));
  DECLARE @productoNorm NVARCHAR(40) = NULLIF(UPPER(LTRIM(RTRIM(COALESCE(@producto_codigo, N'')))), N'');
  DECLARE @usuarioNorm NVARCHAR(80) = LTRIM(RTRIM(COALESCE(@usuario, N'')));

  EXEC dbo.sp_promocion_validar_reglas
    @codigo = @codigoNorm,
    @nombre = @nombreNorm,
    @categoria = @categoriaNorm,
    @producto_codigo = @productoNorm,
    @tipo = @tipo,
    @parametros_json = @parametros_json,
    @vigente_desde = @vigente_desde,
    @vigente_hasta = @vigente_hasta,
    @usuario = @usuarioNorm;

  DECLARE @created TABLE (
    id INT NOT NULL,
    codigo NVARCHAR(40) NOT NULL,
    nombre NVARCHAR(120) NOT NULL,
    categoria NVARCHAR(60) NOT NULL,
    producto_codigo NVARCHAR(40) NULL,
    tipo VARCHAR(20) NOT NULL,
    parametros_json NVARCHAR(MAX) NOT NULL,
    vigente_desde DATE NOT NULL,
    vigente_hasta DATE NOT NULL,
    activo BIT NOT NULL,
    version_bin BINARY(8) NOT NULL,
    actualizado_por NVARCHAR(80) NOT NULL,
    actualizado_en DATETIME2(3) NOT NULL
  );

  BEGIN TRY
    BEGIN TRANSACTION;

    IF EXISTS (
      SELECT 1 FROM dbo.promocion WITH (UPDLOCK, HOLDLOCK)
      WHERE codigo = @codigoNorm
    )
      THROW 50002, N'Ya existe una promoción con el código especificado.', 1;

    INSERT INTO dbo.promocion (
      codigo, nombre, categoria, producto_codigo, tipo,
      parametros_json, vigente_desde, vigente_hasta, activo,
      actualizado_por, actualizado_en
    )
    OUTPUT
      INSERTED.id,
      INSERTED.codigo,
      INSERTED.nombre,
      INSERTED.categoria,
      INSERTED.producto_codigo,
      INSERTED.tipo,
      INSERTED.parametros_json,
      INSERTED.vigente_desde,
      INSERTED.vigente_hasta,
      INSERTED.activo,
      INSERTED.version,
      INSERTED.actualizado_por,
      INSERTED.actualizado_en
    INTO @created (
      id, codigo, nombre, categoria, producto_codigo, tipo,
      parametros_json, vigente_desde, vigente_hasta, activo,
      version_bin, actualizado_por, actualizado_en
    )
    VALUES (
      @codigoNorm, @nombreNorm, @categoriaNorm, @productoNorm, @tipo,
      @parametros_json, @vigente_desde, @vigente_hasta, COALESCE(@activo, 1),
      @usuarioNorm, SYSUTCDATETIME()
    );

    DECLARE @newId INT;
    DECLARE @valoresNuevos NVARCHAR(MAX);

    SELECT TOP 1 @newId = id FROM @created;

    SET @valoresNuevos = (
      SELECT
        id,
        codigo,
        nombre,
        categoria,
        producto_codigo,
        tipo,
        JSON_QUERY(parametros_json) AS parametros,
        vigente_desde,
        vigente_hasta,
        activo,
        CONVERT(VARCHAR(18), version_bin, 1) AS version,
        actualizado_por,
        actualizado_en
      FROM @created
      FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
    );

    INSERT INTO dbo.promocion_historial (
      promocion_id, valores_anteriores, valores_nuevos, usuario, fecha, operacion
    )
    VALUES (
      @newId, NULL, @valoresNuevos, @usuarioNorm, SYSUTCDATETIME(), 'CREAR'
    );

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0
      ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT
    id,
    codigo,
    nombre,
    categoria,
    producto_codigo,
    tipo,
    parametros_json,
    vigente_desde,
    vigente_hasta,
    activo,
    version_bin AS version,
    CONVERT(VARCHAR(18), version_bin, 1) AS version_hex,
    actualizado_por,
    actualizado_en
  FROM @created;
END;
GO

-- Actualización atómica por id + rowversion con auditoría transaccional.
CREATE OR ALTER PROCEDURE dbo.sp_promocion_actualizar
  @id INT,
  @expected_version BINARY(8),
  @codigo NVARCHAR(40),
  @nombre NVARCHAR(120),
  @categoria NVARCHAR(60),
  @producto_codigo NVARCHAR(40) = NULL,
  @tipo VARCHAR(20),
  @parametros_json NVARCHAR(MAX),
  @vigente_desde DATE,
  @vigente_hasta DATE,
  @activo BIT,
  @usuario NVARCHAR(80)
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF @id IS NULL OR @expected_version IS NULL
    THROW 50001, N'El identificador y la versión esperada son obligatorios.', 1;

  DECLARE @codigoNorm NVARCHAR(40) = UPPER(LTRIM(RTRIM(COALESCE(@codigo, N''))));
  DECLARE @nombreNorm NVARCHAR(120) = LTRIM(RTRIM(COALESCE(@nombre, N'')));
  DECLARE @categoriaNorm NVARCHAR(60) = UPPER(LTRIM(RTRIM(COALESCE(@categoria, N''))));
  DECLARE @productoNorm NVARCHAR(40) = NULLIF(UPPER(LTRIM(RTRIM(COALESCE(@producto_codigo, N'')))), N'');
  DECLARE @usuarioNorm NVARCHAR(80) = LTRIM(RTRIM(COALESCE(@usuario, N'')));

  EXEC dbo.sp_promocion_validar_reglas
    @codigo = @codigoNorm,
    @nombre = @nombreNorm,
    @categoria = @categoriaNorm,
    @producto_codigo = @productoNorm,
    @tipo = @tipo,
    @parametros_json = @parametros_json,
    @vigente_desde = @vigente_desde,
    @vigente_hasta = @vigente_hasta,
    @usuario = @usuarioNorm;

  DECLARE @diff TABLE (
    old_id INT NOT NULL,
    old_codigo NVARCHAR(40) NOT NULL,
    old_nombre NVARCHAR(120) NOT NULL,
    old_categoria NVARCHAR(60) NOT NULL,
    old_producto_codigo NVARCHAR(40) NULL,
    old_tipo VARCHAR(20) NOT NULL,
    old_parametros_json NVARCHAR(MAX) NOT NULL,
    old_vigente_desde DATE NOT NULL,
    old_vigente_hasta DATE NOT NULL,
    old_activo BIT NOT NULL,
    old_version_bin BINARY(8) NOT NULL,
    old_actualizado_por NVARCHAR(80) NOT NULL,
    old_actualizado_en DATETIME2(3) NOT NULL,
    new_id INT NOT NULL,
    new_codigo NVARCHAR(40) NOT NULL,
    new_nombre NVARCHAR(120) NOT NULL,
    new_categoria NVARCHAR(60) NOT NULL,
    new_producto_codigo NVARCHAR(40) NULL,
    new_tipo VARCHAR(20) NOT NULL,
    new_parametros_json NVARCHAR(MAX) NOT NULL,
    new_vigente_desde DATE NOT NULL,
    new_vigente_hasta DATE NOT NULL,
    new_activo BIT NOT NULL,
    new_version_bin BINARY(8) NOT NULL,
    new_actualizado_por NVARCHAR(80) NOT NULL,
    new_actualizado_en DATETIME2(3) NOT NULL
  );

  BEGIN TRY
    BEGIN TRANSACTION;

    IF EXISTS (
      SELECT 1 FROM dbo.promocion WITH (UPDLOCK, HOLDLOCK)
      WHERE codigo = @codigoNorm AND id <> @id
    )
      THROW 50002, N'Ya existe una promoción con el código especificado.', 1;

    UPDATE dbo.promocion WITH (ROWLOCK)
    SET
      codigo = @codigoNorm,
      nombre = @nombreNorm,
      categoria = @categoriaNorm,
      producto_codigo = @productoNorm,
      tipo = @tipo,
      parametros_json = @parametros_json,
      vigente_desde = @vigente_desde,
      vigente_hasta = @vigente_hasta,
      activo = COALESCE(@activo, activo),
      actualizado_por = @usuarioNorm,
      actualizado_en = SYSUTCDATETIME()
    OUTPUT
      DELETED.id, DELETED.codigo, DELETED.nombre, DELETED.categoria, DELETED.producto_codigo,
      DELETED.tipo, DELETED.parametros_json, DELETED.vigente_desde, DELETED.vigente_hasta,
      DELETED.activo, DELETED.version, DELETED.actualizado_por, DELETED.actualizado_en,
      INSERTED.id, INSERTED.codigo, INSERTED.nombre, INSERTED.categoria, INSERTED.producto_codigo,
      INSERTED.tipo, INSERTED.parametros_json, INSERTED.vigente_desde, INSERTED.vigente_hasta,
      INSERTED.activo, INSERTED.version, INSERTED.actualizado_por, INSERTED.actualizado_en
    INTO @diff
    WHERE id = @id AND version = @expected_version;

    IF @@ROWCOUNT = 0
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM dbo.promocion WITH (HOLDLOCK) WHERE id = @id)
        THROW 50004, N'Promoción no encontrada.', 1;
      ELSE
        THROW 50003, N'Conflicto de concurrencia: la promoción fue modificada por otro usuario.', 1;
    END;

    DECLARE @operacion VARCHAR(20) = 'ACTUALIZAR';
    SELECT TOP 1
      @operacion = CASE
        WHEN old_activo = 0 AND new_activo = 1
          AND old_codigo = new_codigo AND old_nombre = new_nombre AND old_categoria = new_categoria
          AND COALESCE(old_producto_codigo, N'') = COALESCE(new_producto_codigo, N'')
          AND old_tipo = new_tipo AND old_parametros_json = new_parametros_json
          AND old_vigente_desde = new_vigente_desde AND old_vigente_hasta = new_vigente_hasta
          THEN 'ACTIVAR'
        WHEN old_activo = 1 AND new_activo = 0
          AND old_codigo = new_codigo AND old_nombre = new_nombre AND old_categoria = new_categoria
          AND COALESCE(old_producto_codigo, N'') = COALESCE(new_producto_codigo, N'')
          AND old_tipo = new_tipo AND old_parametros_json = new_parametros_json
          AND old_vigente_desde = new_vigente_desde AND old_vigente_hasta = new_vigente_hasta
          THEN 'DESACTIVAR'
        ELSE 'ACTUALIZAR'
      END
    FROM @diff;

    DECLARE @valoresAnteriores NVARCHAR(MAX) = (
      SELECT
        old_id AS id,
        old_codigo AS codigo,
        old_nombre AS nombre,
        old_categoria AS categoria,
        old_producto_codigo AS producto_codigo,
        old_tipo AS tipo,
        JSON_QUERY(old_parametros_json) AS parametros,
        old_vigente_desde AS vigente_desde,
        old_vigente_hasta AS vigente_hasta,
        old_activo AS activo,
        CONVERT(VARCHAR(18), old_version_bin, 1) AS version,
        old_actualizado_por AS actualizado_por,
        old_actualizado_en AS actualizado_en
      FROM @diff
      FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
    );

    DECLARE @valoresNuevos NVARCHAR(MAX) = (
      SELECT
        new_id AS id,
        new_codigo AS codigo,
        new_nombre AS nombre,
        new_categoria AS categoria,
        new_producto_codigo AS producto_codigo,
        new_tipo AS tipo,
        JSON_QUERY(new_parametros_json) AS parametros,
        new_vigente_desde AS vigente_desde,
        new_vigente_hasta AS vigente_hasta,
        new_activo AS activo,
        CONVERT(VARCHAR(18), new_version_bin, 1) AS version,
        new_actualizado_por AS actualizado_por,
        new_actualizado_en AS actualizado_en
      FROM @diff
      FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
    );

    INSERT INTO dbo.promocion_historial (
      promocion_id, valores_anteriores, valores_nuevos, usuario, fecha, operacion
    )
    VALUES (
      @id, @valoresAnteriores, @valoresNuevos, @usuarioNorm, SYSUTCDATETIME(), @operacion
    );

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0
      ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT
    new_id AS id,
    new_codigo AS codigo,
    new_nombre AS nombre,
    new_categoria AS categoria,
    new_producto_codigo AS producto_codigo,
    new_tipo AS tipo,
    new_parametros_json AS parametros_json,
    new_vigente_desde AS vigente_desde,
    new_vigente_hasta AS vigente_hasta,
    new_activo AS activo,
    new_version_bin AS version,
    CONVERT(VARCHAR(18), new_version_bin, 1) AS version_hex,
    new_actualizado_por AS actualizado_por,
    new_actualizado_en AS actualizado_en
  FROM @diff;
END;
GO

-- Cambio dedicado de estado activo/inactivo con rowversion y auditoría transaccional.
CREATE OR ALTER PROCEDURE dbo.sp_promocion_cambiar_estado
  @id INT,
  @expected_version BINARY(8),
  @activo BIT,
  @usuario NVARCHAR(80)
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF @id IS NULL OR @expected_version IS NULL OR @activo IS NULL
    THROW 50001, N'El identificador, la versión esperada y el estado activo son obligatorios.', 1;

  DECLARE @usuarioNorm NVARCHAR(80) = LTRIM(RTRIM(COALESCE(@usuario, N'')));
  IF @usuarioNorm = N''
    THROW 50001, N'El usuario de auditoría es obligatorio.', 1;

  DECLARE @diff TABLE (
    old_activo BIT NOT NULL,
    old_version_bin BINARY(8) NOT NULL,
    old_actualizado_por NVARCHAR(80) NOT NULL,
    old_actualizado_en DATETIME2(3) NOT NULL,
    new_id INT NOT NULL,
    new_codigo NVARCHAR(40) NOT NULL,
    new_nombre NVARCHAR(120) NOT NULL,
    new_categoria NVARCHAR(60) NOT NULL,
    new_producto_codigo NVARCHAR(40) NULL,
    new_tipo VARCHAR(20) NOT NULL,
    new_parametros_json NVARCHAR(MAX) NOT NULL,
    new_vigente_desde DATE NOT NULL,
    new_vigente_hasta DATE NOT NULL,
    new_activo BIT NOT NULL,
    new_version_bin BINARY(8) NOT NULL,
    new_actualizado_por NVARCHAR(80) NOT NULL,
    new_actualizado_en DATETIME2(3) NOT NULL
  );

  BEGIN TRY
    BEGIN TRANSACTION;

    UPDATE dbo.promocion WITH (ROWLOCK)
    SET
      activo = @activo,
      actualizado_por = @usuarioNorm,
      actualizado_en = SYSUTCDATETIME()
    OUTPUT
      DELETED.activo, DELETED.version, DELETED.actualizado_por, DELETED.actualizado_en,
      INSERTED.id, INSERTED.codigo, INSERTED.nombre, INSERTED.categoria, INSERTED.producto_codigo,
      INSERTED.tipo, INSERTED.parametros_json, INSERTED.vigente_desde, INSERTED.vigente_hasta,
      INSERTED.activo, INSERTED.version, INSERTED.actualizado_por, INSERTED.actualizado_en
    INTO @diff
    WHERE id = @id AND version = @expected_version;

    IF @@ROWCOUNT = 0
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM dbo.promocion WITH (HOLDLOCK) WHERE id = @id)
        THROW 50004, N'Promoción no encontrada.', 1;
      ELSE
        THROW 50003, N'Conflicto de concurrencia: la promoción fue modificada por otro usuario.', 1;
    END;

    DECLARE @operacion VARCHAR(20) = CASE WHEN @activo = 1 THEN 'ACTIVAR' ELSE 'DESACTIVAR' END;

    DECLARE @valoresAnteriores NVARCHAR(MAX) = (
      SELECT
        old_activo AS activo,
        CONVERT(VARCHAR(18), old_version_bin, 1) AS version,
        old_actualizado_por AS actualizado_por,
        old_actualizado_en AS actualizado_en
      FROM @diff
      FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
    );

    DECLARE @valoresNuevos NVARCHAR(MAX) = (
      SELECT
        new_activo AS activo,
        CONVERT(VARCHAR(18), new_version_bin, 1) AS version,
        new_actualizado_por AS actualizado_por,
        new_actualizado_en AS actualizado_en
      FROM @diff
      FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
    );

    INSERT INTO dbo.promocion_historial (
      promocion_id, valores_anteriores, valores_nuevos, usuario, fecha, operacion
    )
    VALUES (
      @id, @valoresAnteriores, @valoresNuevos, @usuarioNorm, SYSUTCDATETIME(), @operacion
    );

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0
      ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT
    new_id AS id,
    new_codigo AS codigo,
    new_nombre AS nombre,
    new_categoria AS categoria,
    new_producto_codigo AS producto_codigo,
    new_tipo AS tipo,
    new_parametros_json AS parametros_json,
    new_vigente_desde AS vigente_desde,
    new_vigente_hasta AS vigente_hasta,
    new_activo AS activo,
    new_version_bin AS version,
    CONVERT(VARCHAR(18), new_version_bin, 1) AS version_hex,
    new_actualizado_por AS actualizado_por,
    new_actualizado_en AS actualizado_en
  FROM @diff;
END;
GO

-- Inicio de recálculo con exclusión global mediante sp_getapplock.
CREATE OR ALTER PROCEDURE dbo.sp_recalculo_iniciar
  @iniciado_por NVARCHAR(80),
  @productos_total INT = 100
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  DECLARE @usuarioNorm NVARCHAR(80) = LTRIM(RTRIM(COALESCE(@iniciado_por, N'')));
  IF @usuarioNorm = N''
    THROW 50001, N'El usuario que inicia el recálculo es obligatorio.', 1;

  IF @productos_total IS NULL OR @productos_total <= 0
    THROW 50001, N'productos_total debe ser mayor que 0.', 1;

  DECLARE @activeId INT = NULL;
  DECLARE @createdId INT = NULL;
  DECLARE @lockResult INT;

  BEGIN TRY
    BEGIN TRANSACTION;

    EXEC @lockResult = sp_getapplock
      @Resource = N'recalculo_ejecucion_global',
      @LockMode = 'Exclusive',
      @LockOwner = 'Transaction',
      @LockTimeout = 5000;

    IF @lockResult < 0
      THROW 50006, N'No se pudo adquirir el bloqueo exclusivo de recálculo.', 1;

    SELECT TOP 1 @activeId = id
    FROM dbo.recalculo_ejecucion
    WHERE estado IN ('PENDIENTE', 'EN_CURSO')
    ORDER BY id DESC;

    IF @activeId IS NOT NULL
    BEGIN
      COMMIT TRANSACTION;
      SELECT
        CAST(1 AS BIT) AS conflict,
        @activeId AS active_id,
        CAST(NULL AS INT) AS id;
      RETURN;
    END;

    INSERT INTO dbo.recalculo_ejecucion (
      estado, progreso_porcentual, iniciado_por, creado_en,
      productos_procesados, productos_total, mensaje
    )
    VALUES (
      'PENDIENTE', 0, @usuarioNorm, SYSUTCDATETIME(),
      0, @productos_total, N'Ejecución en cola esperando worker.'
    );

    SET @createdId = CAST(SCOPE_IDENTITY() AS INT);

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0
      ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT
    CAST(0 AS BIT) AS conflict,
    @createdId AS active_id,
    @createdId AS id;
END;
GO

-- Reclamo atómico de una ejecución PENDIENTE por parte de un worker.
CREATE OR ALTER PROCEDURE dbo.sp_recalculo_reclamar
  @worker_token UNIQUEIDENTIFIER,
  @fallo_simulado BIT,
  @tick_fallo_objetivo TINYINT = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF @worker_token IS NULL
    THROW 50001, N'worker_token es obligatorio.', 1;

  DECLARE @lockResult INT;
  DECLARE @claimed TABLE (
    id INT NOT NULL,
    estado VARCHAR(20) NOT NULL,
    progreso_porcentual TINYINT NOT NULL,
    iniciado_por NVARCHAR(80) NOT NULL,
    creado_en DATETIME2(3) NOT NULL,
    inicio DATETIME2(3) NULL,
    productos_procesados INT NOT NULL,
    productos_total INT NOT NULL,
    worker_token UNIQUEIDENTIFIER NULL,
    heartbeat_en DATETIME2(3) NULL,
    fallo_simulado BIT NOT NULL,
    tick_fallo_objetivo TINYINT NULL
  );

  BEGIN TRY
    BEGIN TRANSACTION;

    EXEC @lockResult = sp_getapplock
      @Resource = N'recalculo_ejecucion_global',
      @LockMode = 'Exclusive',
      @LockOwner = 'Transaction',
      @LockTimeout = 5000;

    IF @lockResult < 0
      THROW 50006, N'No se pudo adquirir el bloqueo exclusivo de reclamo.', 1;

    ;WITH next_job AS (
      SELECT TOP 1 *
      FROM dbo.recalculo_ejecucion
      WHERE estado = 'PENDIENTE'
      ORDER BY id ASC
    )
    UPDATE next_job
    SET
      estado = 'EN_CURSO',
      inicio = SYSUTCDATETIME(),
      heartbeat_en = SYSUTCDATETIME(),
      worker_token = @worker_token,
      fallo_simulado = COALESCE(@fallo_simulado, 0),
      tick_fallo_objetivo = @tick_fallo_objetivo,
      mensaje = N'Recálculo en ejecución.'
    OUTPUT
      INSERTED.id, INSERTED.estado, INSERTED.progreso_porcentual, INSERTED.iniciado_por,
      INSERTED.creado_en, INSERTED.inicio, INSERTED.productos_procesados, INSERTED.productos_total,
      INSERTED.worker_token, INSERTED.heartbeat_en, INSERTED.fallo_simulado, INSERTED.tick_fallo_objetivo
    INTO @claimed;

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0
      ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT * FROM @claimed;
END;
GO

-- Actualización de progreso y heartbeat condicionada a estado EN_CURSO + worker_token propietario,
-- con bloqueo exclusivo breve, monotonicidad y cota superior contra productos_total.
CREATE OR ALTER PROCEDURE dbo.sp_recalculo_actualizar_progreso
  @id INT,
  @worker_token UNIQUEIDENTIFIER,
  @progreso_porcentual TINYINT,
  @productos_procesados INT,
  @mensaje NVARCHAR(400) = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF @id IS NULL OR @worker_token IS NULL
    THROW 50001, N'id y worker_token son obligatorios.', 1;

  IF @progreso_porcentual IS NULL OR @progreso_porcentual > 100
    THROW 50001, N'progreso_porcentual debe estar entre 0 y 100.', 1;

  IF @productos_procesados IS NULL OR @productos_procesados < 0
    THROW 50001, N'productos_procesados debe ser mayor o igual a 0.', 1;

  DECLARE @lockResult INT;
  DECLARE @rowsAffected INT = 0;

  BEGIN TRY
    BEGIN TRANSACTION;

    EXEC @lockResult = sp_getapplock
      @Resource = N'recalculo_ejecucion_global',
      @LockMode = 'Exclusive',
      @LockOwner = 'Transaction',
      @LockTimeout = 5000;

    IF @lockResult < 0
      THROW 50006, N'No se pudo adquirir el bloqueo exclusivo de actualización de progreso.', 1;

    DECLARE @currEstado VARCHAR(20);
    DECLARE @currToken UNIQUEIDENTIFIER;
    DECLARE @currProgreso TINYINT;
    DECLARE @currProcesados INT;
    DECLARE @currTotal INT;

    SELECT
      @currEstado = estado,
      @currToken = worker_token,
      @currProgreso = progreso_porcentual,
      @currProcesados = productos_procesados,
      @currTotal = productos_total
    FROM dbo.recalculo_ejecucion
    WHERE id = @id;

    IF @currEstado = 'EN_CURSO' AND @currToken = @worker_token
    BEGIN
      IF @progreso_porcentual < @currProgreso
        THROW 50001, N'El progreso porcentual no puede retroceder.', 1;

      IF @productos_procesados < @currProcesados
        THROW 50001, N'productos_procesados no puede retroceder.', 1;

      IF @productos_procesados > @currTotal
        THROW 50001, N'productos_procesados no puede exceder productos_total.', 1;

      UPDATE dbo.recalculo_ejecucion
      SET
        progreso_porcentual = @progreso_porcentual,
        productos_procesados = @productos_procesados,
        heartbeat_en = SYSUTCDATETIME(),
        mensaje = COALESCE(@mensaje, mensaje)
      WHERE id = @id
        AND estado = 'EN_CURSO'
        AND worker_token = @worker_token;

      SET @rowsAffected = @@ROWCOUNT;
    END;

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0
      ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT @rowsAffected AS rows_affected;
END;
GO

-- Finalización terminal (OK / ERROR) condicionada a EN_CURSO + worker_token propietario.
CREATE OR ALTER PROCEDURE dbo.sp_recalculo_finalizar
  @id INT,
  @worker_token UNIQUEIDENTIFIER,
  @estado VARCHAR(20),
  @progreso_porcentual TINYINT,
  @productos_procesados INT,
  @mensaje NVARCHAR(400)
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF @estado NOT IN ('OK', 'ERROR')
    THROW 50001, N'El estado final debe ser OK o ERROR.', 1;

  IF @progreso_porcentual IS NULL OR @progreso_porcentual > 100
    THROW 50001, N'progreso_porcentual debe estar entre 0 y 100.', 1;

  IF @productos_procesados IS NULL OR @productos_procesados < 0
    THROW 50001, N'productos_procesados debe ser mayor o igual a 0.', 1;

  DECLARE @lockResult INT;
  DECLARE @rowsAffected INT = 0;

  BEGIN TRY
    BEGIN TRANSACTION;

    EXEC @lockResult = sp_getapplock
      @Resource = N'recalculo_ejecucion_global',
      @LockMode = 'Exclusive',
      @LockOwner = 'Transaction',
      @LockTimeout = 5000;

    IF @lockResult < 0
      THROW 50006, N'No se pudo adquirir el bloqueo exclusivo de finalización.', 1;

    UPDATE dbo.recalculo_ejecucion
    SET
      estado = @estado,
      progreso_porcentual = @progreso_porcentual,
      productos_procesados = @productos_procesados,
      fin = SYSUTCDATETIME(),
      heartbeat_en = SYSUTCDATETIME(),
      mensaje = @mensaje
    WHERE id = @id
      AND estado = 'EN_CURSO'
      AND worker_token = @worker_token
      AND @productos_procesados <= productos_total;

    SET @rowsAffected = @@ROWCOUNT;

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0
      ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT @rowsAffected AS rows_affected;
END;
GO

-- Recuperación de ejecuciones EN_CURSO con heartbeat vencido (> @timeout_segundos).
CREATE OR ALTER PROCEDURE dbo.sp_recalculo_recuperar_huerfanos
  @timeout_segundos INT = 30
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF @timeout_segundos IS NULL OR @timeout_segundos <= 0
    THROW 50001, N'timeout_segundos debe ser mayor que 0.', 1;

  DECLARE @lockResult INT;
  DECLARE @recoveredCount INT = 0;

  BEGIN TRY
    BEGIN TRANSACTION;

    EXEC @lockResult = sp_getapplock
      @Resource = N'recalculo_ejecucion_global',
      @LockMode = 'Exclusive',
      @LockOwner = 'Transaction',
      @LockTimeout = 5000;

    IF @lockResult < 0
      THROW 50006, N'No se pudo adquirir el bloqueo exclusivo de recuperación.', 1;

    UPDATE dbo.recalculo_ejecucion
    SET
      estado = 'ERROR',
      fin = SYSUTCDATETIME(),
      mensaje = N'Ejecución interrumpida por pérdida de latido del worker.'
    WHERE estado = 'EN_CURSO'
      AND DATEDIFF(SECOND, COALESCE(heartbeat_en, inicio, creado_en), SYSUTCDATETIME()) > @timeout_segundos;

    SET @recoveredCount = @@ROWCOUNT;

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0
      ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT @recoveredCount AS recovered_count;
END;
GO

-- Listado paginado de promociones con búsqueda opcional y ordenamiento seguro por whitelist.
CREATE OR ALTER PROCEDURE dbo.sp_promocion_listar
  @categoria NVARCHAR(60) = NULL,
  @tipo VARCHAR(20) = NULL,
  @activo BIT = NULL,
  @vigencia VARCHAR(10) = NULL,
  @hoy_lima DATE = NULL,
  @q NVARCHAR(120) = NULL,
  @sortBy NVARCHAR(40) = NULL,
  @sortDir NVARCHAR(4) = NULL,
  @page INT = 1,
  @page_size INT = 20
AS
BEGIN
  SET NOCOUNT ON;

  DECLARE @safe_page INT = CASE WHEN @page IS NULL OR @page < 1 THEN 1 ELSE @page END;
  DECLARE @safe_page_size INT = CASE
    WHEN @page_size IS NULL OR @page_size < 1 THEN 20
    WHEN @page_size > 100 THEN 100
    ELSE @page_size
  END;
  DECLARE @offset INT = (@safe_page - 1) * @safe_page_size;

  DECLARE @search NVARCHAR(122) = NULL;
  IF @q IS NOT NULL AND LEN(LTRIM(RTRIM(@q))) > 0
    SET @search = N'%' + LTRIM(RTRIM(@q)) + N'%';

  DECLARE @sort_key NVARCHAR(40) = CASE
    WHEN @sortBy IN (N'code', N'categoryName', N'validFrom', N'active', N'updatedAt') THEN @sortBy
    ELSE N'default'
  END;
  DECLARE @dir VARCHAR(4) = CASE
    WHEN LOWER(LTRIM(RTRIM(ISNULL(@sortDir, N'')))) = 'asc' THEN 'ASC'
    ELSE 'DESC'
  END;

  SELECT COUNT(*) AS total
  FROM dbo.promocion
  WHERE (@categoria IS NULL OR UPPER(categoria) = UPPER(@categoria))
    AND (@tipo IS NULL OR tipo = @tipo)
    AND (@activo IS NULL OR activo = @activo)
    AND (
      @vigencia IS NULL
      OR (@vigencia = 'VIGENTE' AND @hoy_lima IS NOT NULL AND vigente_desde <= @hoy_lima AND vigente_hasta >= @hoy_lima)
      OR (@vigencia = 'FUTURA' AND @hoy_lima IS NOT NULL AND vigente_desde > @hoy_lima)
      OR (@vigencia = 'VENCIDA' AND @hoy_lima IS NOT NULL AND vigente_hasta < @hoy_lima)
    )
    AND (@search IS NULL OR codigo LIKE @search OR nombre LIKE @search);

  SELECT
    id, codigo, nombre, categoria, producto_codigo, tipo,
    parametros_json, vigente_desde, vigente_hasta, activo,
    CONVERT(VARCHAR(18), CAST(version AS BINARY(8)), 1) AS version_hex,
    actualizado_por, actualizado_en
  FROM dbo.promocion
  WHERE (@categoria IS NULL OR UPPER(categoria) = UPPER(@categoria))
    AND (@tipo IS NULL OR tipo = @tipo)
    AND (@activo IS NULL OR activo = @activo)
    AND (
      @vigencia IS NULL
      OR (@vigencia = 'VIGENTE' AND @hoy_lima IS NOT NULL AND vigente_desde <= @hoy_lima AND vigente_hasta >= @hoy_lima)
      OR (@vigencia = 'FUTURA' AND @hoy_lima IS NOT NULL AND vigente_desde > @hoy_lima)
      OR (@vigencia = 'VENCIDA' AND @hoy_lima IS NOT NULL AND vigente_hasta < @hoy_lima)
    )
    AND (@search IS NULL OR codigo LIKE @search OR nombre LIKE @search)
  ORDER BY
    CASE WHEN @sort_key = N'code' AND @dir = 'ASC' THEN codigo END ASC,
    CASE WHEN @sort_key = N'code' AND @dir = 'DESC' THEN codigo END DESC,
    CASE WHEN @sort_key = N'categoryName' AND @dir = 'ASC' THEN categoria END ASC,
    CASE WHEN @sort_key = N'categoryName' AND @dir = 'DESC' THEN categoria END DESC,
    CASE WHEN @sort_key = N'validFrom' AND @dir = 'ASC' THEN vigente_desde END ASC,
    CASE WHEN @sort_key = N'validFrom' AND @dir = 'DESC' THEN vigente_desde END DESC,
    CASE WHEN @sort_key = N'active' AND @dir = 'ASC' THEN activo END ASC,
    CASE WHEN @sort_key = N'active' AND @dir = 'DESC' THEN activo END DESC,
    CASE WHEN @sort_key = N'updatedAt' AND @dir = 'ASC' THEN actualizado_en END ASC,
    CASE WHEN @sort_key = N'updatedAt' AND @dir = 'DESC' THEN actualizado_en END DESC,
    actualizado_en DESC,
    id DESC
  OFFSET @offset ROWS FETCH NEXT @safe_page_size ROWS ONLY;
END;
GO

-- Listado paginado de historial de auditoría con búsqueda opcional y ordenamiento seguro.
CREATE OR ALTER PROCEDURE dbo.sp_promocion_historial_listar
  @promocion_id INT,
  @q NVARCHAR(120) = NULL,
  @sortBy NVARCHAR(40) = NULL,
  @sortDir NVARCHAR(4) = NULL,
  @page INT = 1,
  @page_size INT = 10
AS
BEGIN
  SET NOCOUNT ON;

  DECLARE @safe_page INT = CASE WHEN @page IS NULL OR @page < 1 THEN 1 ELSE @page END;
  DECLARE @safe_page_size INT = CASE
    WHEN @page_size IS NULL OR @page_size < 1 THEN 10
    WHEN @page_size > 100 THEN 100
    ELSE @page_size
  END;
  DECLARE @offset INT = (@safe_page - 1) * @safe_page_size;

  DECLARE @search NVARCHAR(122) = NULL;
  IF @q IS NOT NULL AND LEN(LTRIM(RTRIM(@q))) > 0
    SET @search = N'%' + LTRIM(RTRIM(@q)) + N'%';

  DECLARE @sort_key NVARCHAR(40) = CASE
    WHEN @sortBy IN (N'createdAt', N'actionType') THEN @sortBy
    ELSE N'default'
  END;
  DECLARE @dir VARCHAR(4) = CASE
    WHEN LOWER(LTRIM(RTRIM(ISNULL(@sortDir, N'')))) = 'asc' THEN 'ASC'
    ELSE 'DESC'
  END;

  SELECT COUNT(*) AS total
  FROM dbo.promocion_historial
  WHERE promocion_id = @promocion_id
    AND (
      @search IS NULL
      OR operacion LIKE @search
      OR usuario LIKE @search
      OR ISNULL(valores_anteriores, N'') LIKE @search
      OR valores_nuevos LIKE @search
    );

  SELECT id, promocion_id, operacion, valores_anteriores, valores_nuevos, usuario, fecha
  FROM dbo.promocion_historial
  WHERE promocion_id = @promocion_id
    AND (
      @search IS NULL
      OR operacion LIKE @search
      OR usuario LIKE @search
      OR ISNULL(valores_anteriores, N'') LIKE @search
      OR valores_nuevos LIKE @search
    )
  ORDER BY
    CASE WHEN @sort_key = N'actionType' AND @dir = 'ASC' THEN operacion END ASC,
    CASE WHEN @sort_key = N'actionType' AND @dir = 'DESC' THEN operacion END DESC,
    CASE WHEN @sort_key = N'createdAt' AND @dir = 'ASC' THEN fecha END ASC,
    CASE WHEN @sort_key = N'createdAt' AND @dir = 'DESC' THEN fecha END DESC,
    fecha DESC,
    id DESC
  OFFSET @offset ROWS FETCH NEXT @safe_page_size ROWS ONLY;
END;
GO

-- Listado paginado de ejecuciones de recálculo con búsqueda opcional y ordenamiento seguro.
CREATE OR ALTER PROCEDURE dbo.sp_recalculo_listar
  @q NVARCHAR(120) = NULL,
  @sortBy NVARCHAR(40) = NULL,
  @sortDir NVARCHAR(4) = NULL,
  @page INT = 1,
  @page_size INT = 10
AS
BEGIN
  SET NOCOUNT ON;

  DECLARE @safe_page INT = CASE WHEN @page IS NULL OR @page < 1 THEN 1 ELSE @page END;
  DECLARE @safe_page_size INT = CASE
    WHEN @page_size IS NULL OR @page_size < 1 THEN 10
    WHEN @page_size > 100 THEN 100
    ELSE @page_size
  END;
  DECLARE @offset INT = (@safe_page - 1) * @safe_page_size;

  DECLARE @search NVARCHAR(122) = NULL;
  IF @q IS NOT NULL AND LEN(LTRIM(RTRIM(@q))) > 0
    SET @search = N'%' + LTRIM(RTRIM(@q)) + N'%';

  DECLARE @sort_key NVARCHAR(40) = CASE
    WHEN @sortBy IN (N'id', N'status', N'progressPct', N'startedAt') THEN @sortBy
    ELSE N'default'
  END;
  DECLARE @dir VARCHAR(4) = CASE
    WHEN LOWER(LTRIM(RTRIM(ISNULL(@sortDir, N'')))) = 'asc' THEN 'ASC'
    ELSE 'DESC'
  END;

  SELECT COUNT(*) AS total
  FROM dbo.recalculo_ejecucion
  WHERE (
    @search IS NULL
    OR CAST(id AS NVARCHAR(20)) LIKE @search
    OR iniciado_por LIKE @search
    OR ISNULL(mensaje, N'') LIKE @search
    OR estado LIKE @search
  );

  SELECT
    id, estado, progreso_porcentual, iniciado_por, creado_en,
    inicio, fin, productos_procesados, productos_total, mensaje, heartbeat_en
  FROM dbo.recalculo_ejecucion
  WHERE (
    @search IS NULL
    OR CAST(id AS NVARCHAR(20)) LIKE @search
    OR iniciado_por LIKE @search
    OR ISNULL(mensaje, N'') LIKE @search
    OR estado LIKE @search
  )
  ORDER BY
    CASE WHEN @sort_key = N'id' AND @dir = 'ASC' THEN id END ASC,
    CASE WHEN @sort_key = N'id' AND @dir = 'DESC' THEN id END DESC,
    CASE WHEN @sort_key = N'status' AND @dir = 'ASC' THEN estado END ASC,
    CASE WHEN @sort_key = N'status' AND @dir = 'DESC' THEN estado END DESC,
    CASE WHEN @sort_key = N'progressPct' AND @dir = 'ASC' THEN progreso_porcentual END ASC,
    CASE WHEN @sort_key = N'progressPct' AND @dir = 'DESC' THEN progreso_porcentual END DESC,
    CASE WHEN @sort_key = N'startedAt' AND @dir = 'ASC' THEN COALESCE(inicio, creado_en) END ASC,
    CASE WHEN @sort_key = N'startedAt' AND @dir = 'DESC' THEN COALESCE(inicio, creado_en) END DESC,
    id DESC
  OFFSET @offset ROWS FETCH NEXT @safe_page_size ROWS ONLY;
END;
GO
