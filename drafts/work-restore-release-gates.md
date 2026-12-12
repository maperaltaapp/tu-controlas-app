# Recuperación individual V4 — controles antes de beta

Este documento organiza la preparación. No autoriza ni prescribe ejecutar una migración.

## Contrato de la beta

- Capacidad de recuperación desactivada si no se verifica la versión exacta del servidor para esa sesión. La app publicada sigue sirviendo Verificar copia, descargar para consulta y el flujo de cuenta completa. El puente inyectable de la candidata actual solo aparece en loopback y no es una ruta de producción.
- La revisión fija una obra ausente por ID, huella del archivo, huella del expediente enviado, sesión y caducidad; solo el expediente y revisiones mínimas de sus dependencias salen del navegador. La lectura del resultado nunca reenvía el expediente. Verificar de nuevo el ámbito, propietario y dependencias dentro de la transacción.
- Probar una sola escritura con dos conexiones, cambio de dependencia y recuperación tras pérdida de respuesta. Conservar evidencia de los resultados y del recuento en servidor. En nube pública no habilitar primitivas de laboratorio ni acceso directo a tablas de revisión/recibos; usar un único contrato estrecho con identidad derivada de la sesión comprobada.
- No afirmar que existen archivos adjuntos en la copia. No fusionar con una obra que ya está. V2/V3 e historiales de cuenta no pasan por este flujo.

## Referencias que deben quedar cerradas

| Filas del expediente | Requisito para el servidor |
| --- | --- |
| Obra, checklist y excepciones de planificación | ID de obra y propietario exactos; nunca copiar ni modificar registros globales. Conservar referencias externas declaradas, no importar binarios. |
| Tareas y asignaciones | Predecesora y control en la obra elegida, sin ciclos; directorio compartido sin escrituras. Recursos retirados y sus tarifas conservan los identificadores y los rótulos del historial. |
| Plan, versiones operativas, versiones/borradores contractuales | Tareas y fases actuales coherentes; actividad histórica solo si hay evidencia en versiones de la misma obra; instantánea con propietario/obra correctos. La revisión de datos no recalcula progreso ni cambia la fecha base. |
| Partes e incidencias | Un parte sin medición no se transforma en un cero. Elementos y conceptos históricos se conservan; una incidencia con parte referido debe apuntar al mismo expediente. |
| Costes y previsiones | Mantener por ID el vínculo a la partida, parte, asignación, tarifa, coste ya incluido y cadena de revisiones. La función privada de laboratorio comprueba esos vínculos de valoración; falta probar el paquete exacto con todas las variantes válidas de archivos y esquema actuales. No inferir correspondencias por nombres o importes. |
| Eventos | Atribuir por identidad comprobada del registro. Conservar el contenido y orden histórico; no alterar eventos ajenos. El evento generado por importar no reemplaza los originales. Historial eliminado que no pueda atribuirse no se declara recuperado. |

## Reversión de una futura publicación

1. Desactivar «Recuperar esta obra» en web o restaurar la versión web verificada anterior. Bloquear revisiones y confirmaciones nuevas sin bloquear el flujo separado de copias completas.
2. Mantener la lectura de comprobantes de operaciones ya enviadas hasta resolverlas; una desconexión no autoriza a volver a escribir. Confirmar que no quedan confirmaciones pendientes.
3. Revertir solo objetos de la release exacta, con huellas verificadas, incluida la compatibilidad del guard de partes si se modificó. Si los objetos cambiaron después, no ejecutar una reversión automática.
4. No borrar obras recuperadas ni reescribir sus partes o su historial. Evitar retirar los comprobantes necesarios para un resultado aún no verificado. Confirmar estado base y documentar alcance.

Faltan inventario del esquema de destino solo por catálogo, artefactos exactos de migración/reversión, permisos mínimos probados y segunda verificación de una candidata completa antes de pedir aprobación.

## Evidencia end-to-end y acceso mínimo

El ensayo `test-work-restore-app-postgres.cjs` abre Ajustes real en Chromium, selecciona el archivo en Verificar copia y usa un puente exclusivo de loopback hacia una base PostgreSQL 17.12 desechable. Prueba que se mantiene oculta la acción si falta capacidad, cancelar no escribe, se recuperan una obra y su tarea dejando las demás intactas y un comprobante sustituye al reintento tras perder la respuesta. La consulta de la obra y la recuperación de cuenta completa siguen separadas.

Para candidato desplegable: cuatro operaciones externas fijas y pequeñas (capacidad, preparar, confirmar, comprobar resultado), ninguna tabla ni función interna seleccionable por el cliente. Limitar acceso de invitado y confirmar identidad y sesión en servidor. Mantener la capacidad apagada por defecto durante instalación/rollback. Ensayar como cliente autenticado y no autenticado que las funciones internas y las tablas privadas siguen inaccesibles. No incluir ninguna clave privilegiada en el navegador. El puente de loopback no se puede activar en el sitio publicado.
