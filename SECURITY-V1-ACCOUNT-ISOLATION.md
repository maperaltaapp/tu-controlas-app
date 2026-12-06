# TU CONTROLAS — Seguridad multiusuario V1 (paso 7)

Auditoría técnica del 24/11/2026. Estado PARCIAL: todavía NO APTO para comercialización.

## Entorno comprobado

- Supabase: TU CONTROLAS, único proyecto existente y ACTIVE_HEALTHY. Misma referencia, sin migraciones.
- Datos iniciales: 1 cuenta, 8 obras, 217 tareas, 3 Gantt, 6 partes diarios.
- Solo SQL de lectura dentro de transacciones READ ONLY, con identidad original y otra identidad simulada. No se crearon usuarios, ni se modificaron datos, claves, funciones, tablas o sesiones de producción.

## Aislamiento RLS probado en producción, solo lectura

1. Rol authenticated sin identidad JWT: 0 obras, 0 tareas, 0 Gantt, 0 partes y 0 costes visibles.
2. Rol authenticated con identidad de la cuenta propietaria: 8 obras, 217 tareas, 3 Gantt y 6 partes visibles.
3. Rol authenticated con UUID ficticio que no existe en Auth: 0 filas en las 23 tablas de lectura directa, incluidas obras, tareas, Gantt, partes, incidencias, costes, subcontratas, calendario, historial y aprendizaje.
4. Inventario de esquema: 24 tablas public con RLS activada. Las 23 accesibles directamente a authenticated tienen predicados de propietario. La tabla de entregas push no concede SELECT a authenticated. Ninguna tabla pública concede SELECT directo al rol anon.

Estas pruebas NO sustituyen el inicio de sesión real de una segunda cuenta. Tampoco verifican escritura, JWT emitidos, RPC/Edge, rutas Storage, restauración o dispositivos.

## SECURITY DEFINER

El asesor de Supabase detecta 11 RPC ejecutables por authenticated como SECURITY DEFINER. Las once contienen auth.uid(), referencias user_id y search_path explícito; no prueba ausencia de defectos lógicos. Los procedimientos Gantt, partes, borrado, calendario y contratos son utilizados por la aplicación y no se deben revocar sin pruebas.

La prueba test-client-isolation.cjs ahora inspecciona dinámicamente todas las tablas públicas con permisos SELECT autenticados; sus fixtures de PostgreSQL local prueban A/B, referencias cruzadas y RPC de obra ajena. No escriben datos reales.

## Funciones Edge y advertencias

- El gateway MCP usa OAuth propio y contexto RLS. Aunque la plataforma no valida JWT automáticamente en ese endpoint, sí tiene middleware de autenticación; auditar su configuración antes de ofrecerlo a clientes.
- Avisos push: backend con acceso administrativo restringido para entregas y cron; requiere prueba de autorización y destinatarios.
- Correo heredado: conexión de cuenta específica, no ofrecer como función de clientes comerciales.
- Un endpoint del proveedor de tareas retirado devuelve 410; no desactivar sin revisar dependencias.
- Supabase recomienda activar protección contra contraseñas filtradas. Esta opción requiere revisión en Auth Settings y no se ha cambiado mediante este conector.

## Bloqueantes del paso 7

- Crear dos cuentas reales de prueba A/B, autenticar por separado y verificar lectura, escritura, borrado, RPC, sesiones expiradas, cambios de cuenta y documentos sobre una única infraestructura.
- Auditar funcionalmente las 11 RPC elevadas, las funciones Edge y cualquier excepción de administración técnica.
- Comprobar no divulgación de datos tras logout, refresco de tokens, restauración y acceso directo a API.
- Completar las pruebas Android/PC, RGPD y recuperación individual antes de comercializar.

El mismo móvil se puede usar con dos cuentas en perfiles/sesiones independientes, pero conviene también disponer de PC u otro dispositivo. Mantener estado POR PROBAR; la cuenta operativa y todos los datos actuales se conservan.

## Revisión del 06/12/2026 — cabeceras de recuperación (AUD-01, parcial)

Martín confirmó Sol con razonamiento Alto antes de iniciar esta revisión. La lectura de producción se limitó a definiciones, permisos y metadatos; no se consultaron obras, registros de clientes ni secretos.

Inventario actualizado: 25 tablas públicas con RLS, 24 con SELECT autenticado y ninguna con SELECT anónimo; 17 funciones públicas SECURITY DEFINER ejecutables por authenticated. Los inventarios anteriores de este documento son históricos. El contexto privado de recuperación no tiene SELECT para clientes. Su protección completa frente a escritura y sus llamadas privilegiadas siguen formando parte de la auditoría pendiente.

**Defecto reproducido:** en V3/V4, las comparaciones de cabecera mediante `<>` podían dar NULL al faltar formato, versión o propietario, y un IF no rechaza esa condición. En PostgreSQL local se instaló la definición V4 obtenida de producción: retirar únicamente `format` de una copia válida permitió la recuperación. El caso falló con «Missing expected rejection». Las comprobaciones posteriores de user_id por registro seguían activas: este hallazgo no demuestra acceso entre cuentas.

**Corrección:** cambiar únicamente esos predicados y las comprobaciones estructurales de objeto/array a `IS DISTINCT FROM`. La migración verifica que existen las dos funciones y los predicados esperados antes de reemplazar sus definiciones. No modifica sus permisos, propietario, search_path, tablas permitidas, contenidos de copias ni registros de usuarios. Las funciones base conservan su versión histórica y el endurecimiento se aplica como migración posterior.

**Pruebas:** V3 y V4 rechazan campos de cabecera ausentes, nulos o incorrectos, y tablas/conteos ausentes, nulos o con tipo incorrecto. Después recuperan la copia válida con igualdad de datos, rechazan cuenta distinta, destino no vacío y usuario anónimo; B permanece intacta. Ver `test-restore-v3-installed.cjs` y `test-restore-v4.cjs`. La reproducción y las pruebas utilizan exclusivamente cuentas y datos ficticios.

**Aplicación:** migración 20261206153134 aplicada. Se compararon las definiciones resultantes con las dos modificaciones esperadas: coincidencia exacta. Los cuerpos de las otras 15 funciones, y ACL, propietario, search_path y SECURITY DEFINER de las 17, permanecen idénticos. Asesor sin nuevos tipos de aviso. No se consultaron datos de clientes. Integración y CI se verifican en PR #168.

**Estado:** corrección aplicada, integración del PR pendiente de comprobaciones. No cierra AUD-01. Pendientes: terminar la revisión de las 17 funciones y sus delegadas, tablas/políticas y Storage, sesiones y funciones Edge, más autenticación A/B real y prueba de recuperación en entorno de ensayo. No se habilita la comercialización ni Play Store con este bloque.

Criterios consultados: https://supabase.com/docs/guides/database/functions y https://supabase.com/docs/guides/database/postgres/row-level-security .
