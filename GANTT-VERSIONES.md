# Gantt: versiones y edición

Implementación del bloque BETA-F6 del Plan V1. Una obra mantiene su planificación operativa, las referencias originales y todas sus revisiones. No se crean tareas al consultar o modificar referencias.

## Comportamiento

- Tres vistas en el mismo Gantt: actualizada, contractual e inicial/revisiones. Los borradores son editables y las aprobaciones quedan protegidas; aprobar requiere fecha, motivo, alcance e impacto en plazo/costes. Se pueden copiar versiones como nuevos borradores, también entre familias. Las propuestas contractuales anteriores siguen disponibles como origen sin borrarlas.
- En actualizada se superponen contractual roja y planificada naranja, con versión seleccionable, preferencia por cuenta/obra y detalle de desviaciones en días laborables del calendario de obra. Las correspondencias se realizan por identificadores; no por nombres ni posiciones. Una actividad sin correspondencia no recibe fechas inventadas.
- Numeración por padre real, tres niveles, plegado de contenedores, alta con posición/padre/predecesora/desfase firmado y elección de sucesora. En A→B se puede insertar C para obtener A→C→B conservando tipo/desfase del vínculo de B y sus demás predecesoras.
- Barra operativa azul, fechas editables al seleccionar, arrastre de centro/extremos y avance mediante el control de la misma fila. El desplazamiento y el zoom no modifican fechas. Las confirmaciones se reservan para eliminaciones, conflictos reales y referencias protegidas.
- Deshacer/rehacer contextual con iconos, aviso temporal y Ctrl/Cmd+Z, Ctrl/Cmd+Y o Mayús+Z. Respeta edición nativa en campos. La reversión operativa usa snapshots del servidor, mantiene tareas originales y rechaza revisiones o tareas cambiadas. No revierte aprobaciones de referencias. La adopción automática del calendario heredado puede revertirse con la inserción que la originó; no se revierte silenciosamente un calendario de usuario.
- Una columna de peso y edición con prorrateo proporcional, redondeo exacto y cero permitido. Criterio por duración sin costes; fuentes completas de mayor prioridad: previsto actualizado, planificado y oferta. Los datos parciales no se convierten en cero. Los pesos manuales y los anteriores sin criterio registrado se conservan; su sustitución requiere confirmación. Registrar una previsión de costes intenta actualizar los pesos completos sin cambiar fechas ni importes y comunica fallos de sincronización.
- Las referencias aprobadas de planificación pueden asociarse a snapshots económicos propios compatibles. El análisis usa su identificador explícito; no mezcla costes de otra referencia por coincidir su número. Sin desglose compatible no se inventan PV/EV/AC ni costes. Cambiar fechas no cambia la fecha económica.
- PDF de la vista seleccionada y comparación activa, A3 horizontal de una página, título editable, numeración y todas las filas incluso plegadas. Escala multipágina opcional y aviso si el texto queda muy pequeño.

## Datos y compatibilidad

`gantt-reference-versions.sql` añade únicamente `elite_work_plans.reference_versions` y la RPC de guardado de referencias. Conserva columnas, referencias originales y tablas contractuales anteriores. Las aprobaciones no se pueden editar por la RPC; los clientes no tienen UPDATE directo de planes.

`gantt-revision-undo.sql` añade la reversión de snapshots propios y evidencia de tareas retiradas al mismo snapshot de eliminación. No acepta tareas arbitrarias enviadas por el cliente. `gantt-zero-weights.sql` permite pesos cero conservando la suma de hojas al 100 % y el resto de validaciones.

Las referencias están dentro de una tabla que ya forma parte de las copias V4; no se añaden tablas al formato. Su columna es nullable para permitir la recuperación de copias anteriores. Se conserva RLS por propietario. No se cambian credenciales, alojamiento ni documentos del cliente.

Para revertir el frontend, conservar columna y RPC y volver al commit anterior; no borrar referencias ni snapshots. La migración de pesos solo amplía un valor permitido y no reescribe obras existentes.

`gantt-snapshot-size.sql` evita copiar todas las versiones de referencia en cada operación: las conserva una vez en el plan y registra su huella SHA-256 en los snapshots operativos. Las copias anteriores sin ese campo siguen siendo válidas. No se eliminan históricos existentes.

## Comprobaciones

- `npm test`: regresiones existentes más pruebas PostgreSQL de versiones, aprobaciones, tareas intactas, aislamiento A/B, concurrencia y reversión con conservación de IDs.
- `npm run test:gantt-versions-browser`: navegador real con PostgreSQL local y cuentas ficticias; edición/aprobación protegida, referencias, inserción con desfase negativo, avance, deshacer/rehacer, ponderación, eliminación y recuperación, PDF completo y anchos 320–3440 px.
- Las pruebas de navegador y eventos táctiles simulados no sustituyen Android físico. No declarar cierre físico ni aptitud comercial por superar estas comprobaciones.
