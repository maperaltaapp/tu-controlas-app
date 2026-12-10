# P2-2 · Cierre de Conflictos de disponibilidad

Base publicada al arrancar: 411ea3b. No fusionar este borrador por partes. Fuente de alcance:
Plan V1, P2-2 (fila 20). No basta con publicar otra mejora de Gantt.

| Flujo | Evidencia actual | Qué falta antes de cerrar |
| --- | --- | --- |
| Gantt operativo: formulario, alta, cambio de fechas y recursos | Revisión combinada de incidencias y disponibilidad, incluidas fechas de una misma empresa. Los importes y las referencias aprobadas no intervienen. | Cambios por celda y fechas propagadas: Chromium verificó cancelación sin escritura, reanudación del borrador, una incidencia nueva durante el aviso y aceptación exacta guardada en las dos actividades. El arrastre pasa por el mismo guardado y su caso de solape anterior sigue cubierto. Al confirmar un límite de empresa desde edición detallada, el mismo grupo muestra también las incidencias de la otra contrata movida por dependencia. Chromium comprueba que no se escribe antes de confirmar y que las dos actividades guardan su revisión correspondiente. Candidata probada: una incidencia registrada justo antes de guardar invalida la revisión, mantiene el borrador y revierte también las tareas vinculadas. Tras revisar de nuevo se guarda una sola versión. |
| Checklist y Empresas asignadas en Control de Avance, con o sin Gantt | Ambos usan el editor único. La beta relee reservas vigentes y calendario, compara datos relevantes y mantiene la advertencia si falta una lectura. | Candidata en QA: se rechaza una confirmación obsoleta sin guardar. El editor único conserva el propósito y el borrador; dos conexiones comprobadas en PostgreSQL. Reintento, reversión y transición protegidos. No ejecutar archivos parciales. |
| Partes e Incidencias | Piden confirmación separada si se quiere vincular la empresa sugerida; una vinculación general sin fechas/recursos no reserva disponibilidad. | Chromium: cierre sin escribir, un vínculo aun con pérdida de respuesta y conservación íntegra del formulario de Parte o Incidencia sin Gantt. No se crea parte, incidencia ni coste al vincular. |
| Cantidad y capacidad conocida | La capacidad en obras simultáneas de la empresa no equivale a unidades de una máquina. Un solape de fechas no prueba exceso de capacidad. | El catálogo vigente registra unidades de medición, no cuántas máquinas están disponibles. Si solo se conocen fechas, se muestra una posible coincidencia; el límite confirmado de empresas sí se comprueba por obras y calendarios. No sumar horas como máquinas simultáneas. |
| Recuperación y pruebas físicas | Las pruebas de navegador usan datos ficticios. | Restauración V4 aislada: asignaciones activa y retirada, revisión del Gantt y vínculos conservados; la otra cuenta permanece intacta. Falta prueba de interacción en Android real; navegador de escritorio y emulación móvil pasaron. |

Antes de publicar: matriz de alta/cambio y aceptación/cancelación en todos los puntos;
aislamiento por cuenta, error de red, revisión concurrente, mismos días y calendarios,
fechas ausentes, empresa con varios conceptos, y comparación de artefactos publicados.
No tocar datos reales de QA, Play Store ni seguridad general.

## Candidata de concurrencia para reservas (solo QA)

- `reservation-review-context.sql` genera una huella por alcance: obra, empresa, asignación, actividad, concepto, periodo, incidencias y reservas aplicables. Usa campos operativos, no notas; una entrada sin fecha final no amplía el periodo. La sesión solo opera sobre sus propios registros.
- `reservation-review-guard.sql` propone reutilizar el bloqueo por cuenta de Gantt antes de escrituras de fuentes relevantes. El marcador es transitorio. La propuesta no modifica datos ni políticas y no impide todavía guardar desde versiones que no usan el marcador. No es una afirmación de auditoría o de protección de todos los flujos.
- PGlite comprueba alcance, cambios relevantes y guardado no duplicado. La prueba de dos conexiones está configurada en el flujo de QA de solapes y requiere PostgreSQL del servicio aislado. PGlite ya prueba reversión: conserva una confirmación guardada y admite una escritura de cliente anterior. Pendientes: paridad completa de calendarios y alcance, medir bloqueos, verificar ventana de transición y aprobación específica de despliegue.

- El editor común y el vínculo general ya leen el contexto antes y después de sus avisos. Solo contemplan compatibilidad sin RPC ante una ausencia inequívoca; los fallos de red no autorizan un guardado. Se respeta el ID fijo y se mantiene la comprobación de la revisión en ediciones.
- **Reversión cliente/servidor:** si el cliente ya obtuvo una revisión de servidor, solo intenta guardar a través de `tc_save_assignment_reviewed`. Si el RPC desaparece, falla sin usar la ruta anterior; la comprobación de cliente anterior solo procede al comprobar que falta el RPC de contexto antes de mostrar la revisión. PGlite prueba alta y edición, rechazo por revisión antigua y retirada sin cambiar las filas guardadas. Se añadió a Chromium la simulación de pérdida del RPC entre revisar y guardar. Falta validar la versión exacta en CI y los efectos sobre todas las rutas de publicación.

## Candidata coordinada

`release-candidate.sql` es un único SQL transaccional generado con los cuatro componentes. El preflight de solo lectura confirmó que la función revisada de Gantt ya está instalada con huella `015960e56224aefaeb63f415eacaf63c`; no se leyeron registros de obra ni se aplicó nada. El candidato exige esa huella y la columna de actividad de tipo texto. Su reversión valida las huellas de las funciones nuevas y elimina solo los objetos aditivos; no toca registros ni políticas.

Antes del despliegue: verificar el SHA exacto y los tres flujos, comprobar ausencia de objetos homónimos, pedir autorización específica para el SQL conjunto más la beta web, preparar reversión y no tocar Play Store. Los clientes anteriores conservan la ruta existente hasta recargar. Los nuevos nunca reenvían un guardado defendido por una ruta antigua si el servidor retira una función durante la transición. Validar de nuevo ambas partes y conservar pendiente la comprobación física si no hay dispositivo.
