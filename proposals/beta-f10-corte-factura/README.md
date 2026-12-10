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
- Riesgo de despliegue: el servidor decide el importe que se guarda. Una pestaña con el JavaScript anterior puede mostrar un acumulado distinto antes de guardar aunque el servidor aplique la regla nueva. No desplegar en dos momentos de uso normal. Antes de aprobar, acordar cómo impedir guardados de planilla durante la transición y cómo exigir recarga de las sesiones abiertas. No prometer que una publicación de GitHub Pages actualiza pestañas ya abiertas.
- Si se autoriza el despliegue después de resolver esa transición: confirmar otra vez la huella y la versión de la web; aplicar y verificar ambos componentes; comprobar huella candidata `3fd91bca9ec25e8e989f2bcad98f69b6` y los bytes publicados antes de reanudar guardados. Mantener el SQL de reversión y el SHA web previo listos. La reversión conserva todas las planillas ya guardadas: no borra, no reescribe y no corrige automáticamente datos históricos.
