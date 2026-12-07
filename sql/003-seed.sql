SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- Catálogo ficticio de productos (moneda referencial PEN).
DECLARE @catalogo TABLE (
  codigo NVARCHAR(40) NOT NULL,
  nombre NVARCHAR(120) NOT NULL,
  categoria NVARCHAR(60) NOT NULL,
  precio_referencia DECIMAL(18, 2) NOT NULL
);

INSERT INTO @catalogo (codigo, nombre, categoria, precio_referencia)
VALUES
  (N'PROD-ARROZ-5KG', N'Arroz Extra Costeño 5 kg', N'ABARROTES', 22.90),
  (N'PROD-ACEITE-1L', N'Aceite Vegetal Clásico 1 L', N'ABARROTES', 9.50),
  (N'PROD-GASEOSA-3L', N'Gaseosa Cola Familiar 3 L', N'BEBIDAS', 11.50),
  (N'PROD-AGUA-625ML', N'Agua Mineral Sin Gas 625 ml', N'BEBIDAS', 2.50),
  (N'PROD-LECHE-6PK', N'Leche Evaporada Pack x 6', N'LACTEOS', 24.00),
  (N'PROD-YOGURT-1L', N'Yogurt Bebible Fresa 1 L', N'LACTEOS', 7.90),
  (N'PROD-DETERG-2KG', N'Detergente Polvo Floral 2 kg', N'LIMPIEZA', 19.90),
  (N'PROD-SHAMPOO-400', N'Shampoo Hidratante 400 ml', N'CUIDADO_PERSONAL', 16.50);

INSERT INTO dbo.catalogo_producto (codigo, nombre, categoria, precio_referencia, activo)
SELECT c.codigo, c.nombre, c.categoria, c.precio_referencia, 1
FROM @catalogo c
WHERE NOT EXISTS (
  SELECT 1 FROM dbo.catalogo_producto p WHERE p.codigo = c.codigo
);
GO

-- Promociones ficticias de prueba insertadas mediante sp_promocion_crear
-- para garantizar auditoría transaccional desde el seed inicial.
DECLARE @seedActor NVARCHAR(80) = N'seed-inicial';

IF NOT EXISTS (SELECT 1 FROM dbo.promocion WHERE codigo = N'PROMO-ABARROTES-15')
BEGIN
  EXEC dbo.sp_promocion_crear
    @codigo = N'PROMO-ABARROTES-15',
    @nombre = N'15% en Abarrotes seleccionados',
    @categoria = N'ABARROTES',
    @producto_codigo = NULL,
    @tipo = 'PORCENTAJE',
    @parametros_json = N'{"percentage":"15.00","capAmount":"25.00"}',
    @vigente_desde = '2026-01-01',
    @vigente_hasta = '2026-12-31',
    @activo = 1,
    @usuario = @seedActor;
END;

IF NOT EXISTS (SELECT 1 FROM dbo.promocion WHERE codigo = N'PROMO-LACTEOS-FIJO5')
BEGIN
  EXEC dbo.sp_promocion_crear
    @codigo = N'PROMO-LACTEOS-FIJO5',
    @nombre = N'S/ 5.00 de descuento en Lácteos',
    @categoria = N'LACTEOS',
    @producto_codigo = NULL,
    @tipo = 'MONTO_FIJO',
    @parametros_json = N'{"amount":"5.00","minimumPurchase":"30.00"}',
    @vigente_desde = '2026-01-01',
    @vigente_hasta = '2026-12-31',
    @activo = 1,
    @usuario = @seedActor;
END;

IF NOT EXISTS (SELECT 1 FROM dbo.promocion WHERE codigo = N'PROMO-2X1-GASEOSA')
BEGIN
  EXEC dbo.sp_promocion_crear
    @codigo = N'PROMO-2X1-GASEOSA',
    @nombre = N'2x1 en Gaseosa Cola Familiar 3 L',
    @categoria = N'BEBIDAS',
    @producto_codigo = N'PROD-GASEOSA-3L',
    @tipo = 'DOS_POR_UNO',
    @parametros_json = N'{"productCode":"PROD-GASEOSA-3L"}',
    @vigente_desde = '2026-06-01',
    @vigente_hasta = '2026-12-31',
    @activo = 1,
    @usuario = @seedActor;
END;

IF NOT EXISTS (SELECT 1 FROM dbo.promocion WHERE codigo = N'PROMO-PRECIO-DETERG')
BEGIN
  EXEC dbo.sp_promocion_crear
    @codigo = N'PROMO-PRECIO-DETERG',
    @nombre = N'Precio especial Detergente 2 kg',
    @categoria = N'LIMPIEZA',
    @producto_codigo = N'PROD-DETERG-2KG',
    @tipo = 'PRECIO_ESPECIAL',
    @parametros_json = N'{"price":"15.90"}',
    @vigente_desde = '2026-01-01',
    @vigente_hasta = '2026-12-31',
    @activo = 1,
    @usuario = @seedActor;
END;

IF NOT EXISTS (SELECT 1 FROM dbo.promocion WHERE codigo = N'PROMO-VERANO-VENCIDA')
BEGIN
  EXEC dbo.sp_promocion_crear
    @codigo = N'PROMO-VERANO-VENCIDA',
    @nombre = N'Campaña Verano Bebidas (vencida)',
    @categoria = N'BEBIDAS',
    @producto_codigo = NULL,
    @tipo = 'PORCENTAJE',
    @parametros_json = N'{"percentage":"10.00"}',
    @vigente_desde = '2026-01-01',
    @vigente_hasta = '2026-03-31',
    @activo = 1,
    @usuario = @seedActor;
END;

IF NOT EXISTS (SELECT 1 FROM dbo.promocion WHERE codigo = N'PROMO-NAVIDAD-FUTURA')
BEGIN
  EXEC dbo.sp_promocion_crear
    @codigo = N'PROMO-NAVIDAD-FUTURA',
    @nombre = N'Campaña Cuidado Personal Fin de Año',
    @categoria = N'CUIDADO_PERSONAL',
    @producto_codigo = N'PROD-SHAMPOO-400',
    @tipo = 'PORCENTAJE',
    @parametros_json = N'{"percentage":"20.00","capAmount":"15.00"}',
    @vigente_desde = '2027-11-01',
    @vigente_hasta = '2027-12-31',
    @activo = 0,
    @usuario = @seedActor;
END;
GO
