# BETA-F10 · Coste devengado antes de la fecha de factura

**Estado:** corrección aplicada en el proyecto Supabase de TU CONTROLAS como migración `20261210165942_beta_f10_registered_costs_invoice_cutoff_v2`. El cambio de este paquete la registra en Git y añade su prueba a la suite habitual; no vuelve a aplicar SQL sobre la base conectada.

## Comportamiento

- En cada fecha de corte se consideran solo los apuntes y revisiones correspondientes a ese día económico. Una valoración conciliada cuenta como devengo hasta la fecha de su factura exacta.
- La factura vinculada debe existir, corresponder a la misma cuenta y obra, y respetar el ámbito de actividad. Una valoración general de obra puede vincularse con una factura imputada a una actividad; una valoración específica de actividad no se concilia con una factura de otra actividad.
- La serie diaria registra el movimiento neto. Si hay valoraciones de 120,38 € y 49,62 € antes de una factura de 300 €, al entrar la factura la curva añade 130 €, sin duplicar las valoraciones.
- Vínculos ausentes o inválidos y registros anulados no generan costes inferidos. Los históricos confirmados no se reescriben; el cambio no añade tablas, permisos ni políticas y no habilita importes negativos.
- El cliente y el disparador de base de datos identifican la regla `cutoff-v2` al guardar desde registros. Una pestaña antigua no puede guardar una planilla calculada con la regla anterior. Las planillas manuales y los reintentos idempotentes conservan su comportamiento.

## Evidencia

- La lista de migraciones de Supabase confirma la versión `20261210165942`.
- Verificación de solo lectura del 13/12/2026: el validador del disparador coincide con la huella candidata `93126717fd0d0b6f1e380d8c84e60d3b`, permanece como invocador (`security_definer = false`) y conserva `search_path` vacío. No se leyeron apuntes ni se escribieron datos durante esta comprobación.
- `node test-accrual-cutoff.cjs` ejecuta la migración versionada en PostgreSQL desechable con propietarios y datos ficticios. Comprueba cinco cortes, suma de +130 €, alcance de facturas, valoraciones anuladas, conservación de planillas históricas, aislamiento entre propietarios, compatibilidad entre versiones, idempotencia y reversión exacta.
- La suite habitual incluye la prueba y el QA de navegador usa la migración versionada.

## Archivos de referencia

`candidate.sql` conserva el texto de QA previo a la migración versionada. `rollback.sql` es una reversión de emergencia que exige la huella candidata y restaura la función original sin borrar ni reescribir planillas. La prueba automática ejecuta también esta reversión en su base desechable.
