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
