# P2-2: paridad de solapes de actividades (borrador, no publicar)

Un solape significa que la misma empresa figura en dos actividades en un día
laborable para ambas obras. No significa falta de cuadrillas. Los intervalos son
inclusivos; los festivos separan grupos de días. La capacidad explícita por
recurso, sus cantidades y sus reservas siguen siendo una comprobación distinta.
Una reserva de máquina no se desplaza al mover la actividad. Hitos: si tienen
empresa y fecha laborable explícitas se consideran una asignación de ese día.
Se omiten obras archivadas, empresas retiradas, proveedores de suministro y
contenedores del Gantt. Los planes antiguos sin calendario se leen como
intervalos de días naturales, hasta que el guardado existente les aplique otro
calendario. El consumidor tiene que entregar el calendario **efectivo**, no una
mezcla de excepciones locales y globales ni un calendario reconstruido desde el
dispositivo. La entrada es una instantánea validada con IDs de obra y actividad
únicos en sus respectivos ámbitos, fechas ISO y periodos máximos de 3660 días.

El borrador no registra una RPC ni modifica tablas o flujos de guardado. No se
carga el JS desde la app. Se puede comprobar con
`node test-gantt-overlap-preview.cjs`. Los datos de prueba son ficticios.

## Integración que falta antes de publicar

1. Calcular el conjunto anterior y el propuesto bajo el mismo contrato
   transaccional del guardado de Gantt, con planes y calendarios vigentes y
   filas normalizadas. No reutilizar un motivo genérico como aceptación de
   cualquier cambio posterior. El conjunto canónico se compara de nuevo al
   confirmar; si cambió, volver a mostrar el aviso sin guardar nada. Conservar
   las revisiones, el historial y la validación del guardado actual.
2. Conectar la vista previa y el rechazo controlado del servidor con los flujos
   de edición individual, edición múltiple, arrastre y fechas en línea. El
   aviso dice «Conflicto de disponibilidad» y muestra empresa, las dos
   actividades, las obras y los días. «Modificar» conserva el borrador sin
   grabar; «Asignar igualmente» confirma solo el aviso que la persona vio.
3. Probar cambios de calendario de una obra y festivos comunes porque también
   pueden crear o eliminar solapes. Validar que el mismo identificador se
   conserva desde Checklist, Control de Avance y Avances y Subcontratas y que
   no aparece dos veces el mismo aviso al consultar una asignación ya guardada.
   Hacer una prueba de concurrencia real antes de aceptar, una del historial,
   una de carga con varias obras y una de navegador en móvil y escritorio.
4. Si hace falta desplegar una nueva función o migración, mantener el
   comportamiento de clientes antiguos, probar con y sin aquella, documentar
   versión exacta y preparar reversión. No desplegar este borrador ni el PR #81.

El algoritmo compara pares. No pretende cuantificar saturación ni sustituir
los avisos actuales de incidencias o disponibilidad por obra. El conjunto
retornado incluye solo pares que involucren la obra consultada. Los textos
visibles se resuelven por identificador en el ámbito de la vista, no se usan
como identidad de aceptación.
