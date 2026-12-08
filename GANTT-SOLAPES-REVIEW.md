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

El borrador añade una llamada de guardado revisado para QA. Solo el entorno de
pruebas instala el SQL; todavía no está empaquetado como migración ni publicado.
El guardado revisado llama primero a la operación canónica bajo el mismo
bloqueo, comprueba los datos normalizados y revierte toda la transacción si es
necesario revisar las coincidencias. Clientes sin esa RPC solo conservan el
guardado anterior si el servidor responde explícitamente que no existe.
Pruebas con datos ficticios: `node test-gantt-overlap-preview.cjs`,
`node test-gantt-overlap-save.cjs`, `node test-gantt-overlap-client.cjs` y
`TC_GANTT_OVERLAP_QA=1 node test-gantt-overlap-browser.cjs` (Chromium).

## Integración que falta antes de publicar

1. La edición individual, edición global, fechas en línea y arrastre ya están
   probadas en Chromium con el guardado revisado. Falta combinar la revisión con
   los avisos existentes de disponibilidad e incidencias entre obras. No eliminar
   el control vigente ni registrar la misma aceptación dos veces.
2. La prueba local verifica la reversión de plan, tareas, revisiones e
   historial; simula una segunda obra que cambia **entre** ver y confirmar.
   Todavía no mide dos transacciones simultáneas. Ampliar la prueba de
   concurrencia al servidor de pruebas apropiado y medir el coste con varias
   obras antes de desplegar.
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
