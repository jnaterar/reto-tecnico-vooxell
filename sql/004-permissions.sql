SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- Rol de runtime con privilegio mínimo: solo lectura de tablas y ejecución de SPs.
-- No recibe permisos DML directos ni pertenece a db_owner / sysadmin.
IF DATABASE_PRINCIPAL_ID(N'rol_promociones_runtime') IS NULL
BEGIN
  CREATE ROLE rol_promociones_runtime;
END;
GO

IF DATABASE_PRINCIPAL_ID(N'$(RUNTIME_USER)') IS NOT NULL
BEGIN
  ALTER ROLE rol_promociones_runtime ADD MEMBER [$(RUNTIME_USER)];
END;
GO

-- Lectura controlada de tablas de negocio, catálogo, historial y ejecuciones.
GRANT SELECT ON OBJECT::dbo.catalogo_producto TO rol_promociones_runtime;
GRANT SELECT ON OBJECT::dbo.promocion TO rol_promociones_runtime;
GRANT SELECT ON OBJECT::dbo.promocion_historial TO rol_promociones_runtime;
GRANT SELECT ON OBJECT::dbo.recalculo_ejecucion TO rol_promociones_runtime;
GO

-- Ejecución únicamente de procedimientos públicos de dominio y recálculo.
GRANT EXECUTE ON OBJECT::dbo.sp_promocion_crear TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_promocion_actualizar TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_promocion_cambiar_estado TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_promocion_listar TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_promocion_historial_listar TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_recalculo_iniciar TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_recalculo_reclamar TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_recalculo_actualizar_progreso TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_recalculo_finalizar TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_recalculo_recuperar_huerfanos TO rol_promociones_runtime;
GRANT EXECUTE ON OBJECT::dbo.sp_recalculo_listar TO rol_promociones_runtime;
GO

-- Bloqueo explícito de DML directo para impedir bypass de auditoría o alteración del historial.
DENY INSERT, UPDATE, DELETE ON OBJECT::dbo.catalogo_producto TO rol_promociones_runtime;
DENY INSERT, UPDATE, DELETE ON OBJECT::dbo.promocion TO rol_promociones_runtime;
DENY INSERT, UPDATE, DELETE ON OBJECT::dbo.promocion_historial TO rol_promociones_runtime;
DENY INSERT, UPDATE, DELETE ON OBJECT::dbo.recalculo_ejecucion TO rol_promociones_runtime;
GO
