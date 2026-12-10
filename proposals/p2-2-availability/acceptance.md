# P2-2 · Cierre de Conflictos de disponibilidad

Base publicada al arrancar: 411ea3b. No fusionar este borrador por partes. Fuente de alcance:
Plan V1, P2-2 (fila 20). No basta con publicar otra mejora de Gantt.

| Flujo | Evidencia actual | Qué falta antes de cerrar |
| --- | --- | --- |
| Gantt operativo: formulario, alta, cambio de fechas y recursos | Revisión combinada de incidencias y disponibilidad, incluidas fechas de una misma empresa. Los importes y las referencias aprobadas no intervienen. | Cambios por celda y fechas propagadas: Chromium verificó cancelación sin escritura, reanudación del borrador, una incidencia nueva durante el aviso y aceptación exacta guardada en las dos actividades. El arrastre pasa por el mismo guardado y su caso de solape anterior sigue cubierto. Falta integrar también los cambios propagados de varios contratistas cuando hay un límite de empresa confirmado, y la validación del servidor. |
| Checklist y Empresas asignadas en Control de Avance, con o sin Gantt | Ambos usan el editor único. La beta relee reservas vigentes y calendario, compara datos relevantes y mantiene la advertencia si falta una lectura. | Validación de concurrencia en el servidor entre esa relectura y la confirmación, para aceptar solo la revisión vigente y conservar reintentos sin duplicados. |
| Partes e Incidencias | Piden confirmación separada si se quiere vincular la empresa sugerida; una vinculación general sin fechas/recursos no reserva disponibilidad. | Ensayo completo de aviso y confirmación de vínculo sin Gantt, incidencias nuevas mientras el formulario está abierto, reintento y aislamiento por cuenta. |
| Cantidad y capacidad conocida | La capacidad en obras simultáneas de la empresa no equivale a unidades de una máquina. Un solape de fechas no prueba exceso de capacidad. | Confirmar fuente de unidades disponibles por recurso y qué unidades representan simultaneidad. No sumar horas de un periodo como máquinas simultáneas ni inventar capacidad. |
| Recuperación y pruebas físicas | Las pruebas de navegador usan datos ficticios. | Recuperación de una asignación con su revisión, referencias intactas; verificar Android real y ordenador. |

Antes de publicar: matriz de alta/cambio y aceptación/cancelación en todos los puntos;
aislamiento por cuenta, error de red, revisión concurrente, mismos días y calendarios,
fechas ausentes, empresa con varios conceptos, y comparación de artefactos publicados.
No tocar datos reales de QA, Play Store ni seguridad general.
