# BETA-F10 · Coste devengado antes de la fecha de factura

**Propuesta para revisión. No desplegar ni integrar una sola mitad.** Los archivos SQL de este directorio no se ejecutan automáticamente. No se han aplicado en Supabase ni sobre ninguna obra real.

## Contrato de la corrección

- En cada fecha de corte se consideran solo los apuntes y revisiones que corresponden a ese día económico. Una valoración conciliada cuenta como devengo hasta que entra su factura exacta. La factura debe existir, pertenecer a la misma cuenta y obra y respetar el vínculo de actividad (una valoración general de obra puede conciliarse con una factura asignada a actividad, como permite el control actual).
- La serie diaria registra el movimiento neto. Ejemplo: partes de 120,38 € y 49,62 € antes de una factura de 300 €: la curva sube 130 € al entrar la factura, sin multiplicarla por ambos partes. Un registro anulado, un vínculo inválido o ausente no aporta un coste inferido.
- No se reescriben planillas históricas confirmadas, facturas, partes ni valoraciones. No se cambian permisos, tablas ni políticas. El esquema actual no admite costes negativos; esta propuesta no habilita abonos como apuntes negativos. El límite se mantiene probado.
- La previsión manual conserva su acumulado original. En modo registros, la nueva lectura aplica la misma política al cálculo de planilla, AC, CPI y curva. La actualización operativa de valoraciones no usa la serie histórica para decidir saldos ni los permisos de edición.

## Revisión y reversión

1. Ejecutar `node test-accrual-cutoff-draft.cjs` en la base desechable de QA. Comprueba los cinco cortes, el movimiento de +130 €, enlaces sin ámbito, anulación, ausencia de datos y la inmutabilidad de una planilla ya guardada.
2. `candidate.sql` requiere la huella exacta del validador histórico después del parche de contexto de planificación actualmente versionado. Sustituye solo el cálculo del acumulado. `rollback.sql` exige la huella de la candidata, repone la definición exacta original y no toca registros.
3. Antes de una aprobación específica, verificar el esquema y huellas reales en modo de solo lectura y acordar el momento del despliegue coordinado. Si servidor y cliente no están alineados, no activar el cambio. Ante discrepancia tras un despliegue autorizado, revertir ambas mitades; nunca borrar los cierres que se hayan registrado.

## Comprobación y preparación sobre la beta vigente (10/12/2026)

- Base web de la propuesta: `a01d0e5573316e625fc558a7eca3447c6241607a`. Se conservan las mejoras de validación de apuntes y rendimiento de la curva incorporadas a la beta después del primer borrador.
- Se comprobó el catálogo de TU CONTROLAS en modo de solo lectura: huella `316d380185f4f8c28657c32ad3f413ff`, un disparador activo en la tabla prevista y función ejecutada como invocador. No se leyeron apuntes ni se aplicó la propuesta al proyecto.
- Protección durante la transición: los guardados nuevos en modo «de los registros» declaran la versión de la regla en el contexto de la solicitud. El disparador actualizado exige ese marcador antes de verificar el contexto canónico y lo retira; así una pestaña antigua no puede guardar un importe calculado con otra regla. El disparador anterior rechaza el contexto nuevo por no coincidir con el contexto canónico. La protección también está presente si el cliente intenta guardar directamente en la tabla. Manual, históricos almacenados y reintentos de un ID ya confirmado mantienen su comportamiento. Durante el despliegue puede ser necesario recargar la pestaña para guardar desde registros; no se promete recarga automática de las sesiones.
- Reproducir ambos cruces de versión, ningún registro escrito en caso rechazado, un reintento con ID estable y reversión: `node test-accrual-cutoff-draft.cjs`. Para la prueba completa de navegador con el validador candidato en la base desechable: `npm run test:gantt-versions-browser`. El servidor de pruebas local instala esta propuesta solo en su base desechable si el archivo forma parte de la candidata; no es una migración automática en Supabase ni en GitHub Pages.
- Si se autoriza el despliegue después de resolver esa transición: confirmar otra vez la huella y la versión de la web; aplicar y verificar ambos componentes; comprobar huella candidata `93126717fd0d0b6f1e380d8c84e60d3b` y los bytes publicados antes de reanudar guardados. Mantener el SQL de reversión y el SHA web previo listos. La reversión conserva todas las planillas ya guardadas: no borra, no reescribe y no corrige automáticamente datos históricos.
