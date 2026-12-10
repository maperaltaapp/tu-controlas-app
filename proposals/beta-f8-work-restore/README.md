# BETA-F8 — recuperación individual V4

Este directorio es una propuesta para revisión y pruebas, no una migración automática. El cliente no permite recuperar salvo que el servidor responda con el protocolo y la versión exactos de la sesión. La compuerta del servidor está vacía durante la instalación. No se incluye un identificador de cuenta ni un encendido global.

- `candidate.sql`: instalación conjunta, con preflight de sesión, bloqueo P2-2 y huella del guard anterior de partes. Contiene cuatro operaciones autenticadas fijas y ningún permiso de cliente sobre tablas o funciones privadas.
- `rollback.sql`: bloquea nuevas confirmaciones, conserva los comprobantes para resultados pendientes y restaura el guard anterior exacto sin tocar obras, partes ni historial.
- `node proposals/beta-f8-work-restore/build.cjs` y `node proposals/beta-f8-work-restore/build-rollback.cjs` reproducen ambos archivos a partir de las fuentes versionadas.
- La recuperación es solo para una obra ausente por ID en una copia V4 íntegra, con autorización de la sesión y reconfirmación del usuario. No fusiona una obra existente. Los documentos externos no forman parte del archivo. El historial que no pueda atribuirse por identidad no se declara recuperado.
- Límite del contrato: 2.000 filas de la obra y 5 MiB. Si no verifica relaciones complejas o dependencias, no escribe. V2/V3, descarga de consulta y recuperación de cuenta completa siguen separados.
- Tras una respuesta de escritura perdida, el cliente comprueba el recibo de la misma obra/huella. No reenvía una escritura sin confirmación. El resultado solo se devuelve a la sesión que realizó la revisión.

Control de publicación: comprobar el commit y CI, confirmar el alcance de la migración y el grupo beta autorizado, instalar sin habilitar, verificar la web y la configuración, y habilitar únicamente las cuentas autorizadas. Verificar resultado antes de cambiar el estado de Drive. No ejecutar habilitación o SQL de producción por el solo hecho de que los ensayos locales hayan pasado.
