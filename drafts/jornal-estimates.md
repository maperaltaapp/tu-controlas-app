# Coste estimado de jornales

Pedido del 11/12: valorar por primera vez un jornal en Costes de partes; al cargar el mismo recurso de la misma empresa y obra en un parte posterior, proponer y registrar el coste estimado. Por ejemplo, 3 × 80 € = 240 €. Precio editable para ese parte, sin cambiar la tarifa ni valores previos. No trasladar el precio a otra obra; el recurso sí puede seguir apareciendo.

## Implementación en curso

La función pura `jornalEstimate` reutiliza el cálculo monetario existente, exige una valoración anterior válida del mismo recurso/empresa/obra, usa la tarifa vigente de esa fecha si es inequívoca y mantiene una estimación ya guardada. No rellena un coste si faltan cantidad o precio, y un 0 es válido. Ni la estimación ni su edición cuentan como un coste real. Todavía no está conectada a pantallas ni guardados.

## Pendiente antes de publicar

- Persistir una estimación separada del libro económico y sin copiar importes a otra obra. Validar por propietario, obra, parte, grupo normalizado y recurso. Una fila estable por grupo y día; no recalcular históricos y no modificar partes pasados al cambiar la tarifa. Ni importación ni uso de una estimación aislada cambia la tarifa base.
- Integrarla en alta/edición individual y lotes. La creación del parte y estimación no debe producir duplicados al reintentar. Permitir cambiar solo el precio del parte (incluido cero); si se cambia empresa o recurso limpiar el precio de la selección anterior. Antes de comprobarlo no publicar solo una vista previa.
- En Costes de partes mostrar específicamente “Estimado” y conservar el mecanismo existente de valoración. Cuando exista valoración o factura equivalente, no sumar la estimación a los costes reales ni mostrarla como un segundo coste del mismo trabajo.
- Verificar navegador móvil con dos días, ajuste puntual, siguiente parte, dos obras, conservación de históricos, distintos recursos, lote, interrupción y ausencia de precio. Probar transacciones con datos ficticios y aplicar solamente en beta web tras validación y controles aplicables.

## Candidata integrada

El guardado existente de Partes (incluidos lotes) calcula el estimado del grupo de jornales y lo guarda junto con el parte, sin asiento. Costes de partes muestra el importe y «Editar precio estimado», con vista previa y reintento seguro. Editar el estimado no cambia la fecha de revisión operativa ni invalida otras valoraciones del día. Al confirmar una valoración oficial se deja de mostrar el estimado como un coste adicional. El rollback conserva los estimados históricos.

Chromium 390 px con datos ficticios: valoración de referencia, 240 € automáticos, edición a 255 €, reintento tras perder respuesta, 240 € en el siguiente parte, lote de 160 € y 320 €, otra obra sin precio. PostgreSQL local probó ambos propietarios, tarifa por fecha, cero, sin dato y reversión. No desplegado.

## Aclaración posterior de Martín

No publicar la versión anterior #406. En Registro de empresas, un precio por recurso y unidad muestra la fecha y obra de su último uso (distinta de la vigencia). En el siguiente parte, si hay dos precios anteriores/nuevos, se ofrecen y no se aplica ninguno sin que el usuario elija. Una referencia de otra obra nunca se aplica automáticamente. Mantener el coste separado del libro económico. Cambios aún en candidata: historial de empresa y selección pendiente en SQL; falta integrar selector en Partes/Costes de partes, probar elección/último uso y publicar después.

### Último precio confirmado

Después de que el usuario elige un precio o confirma una valoración, el siguiente parte de esa misma obra, empresa y recurso mantiene ese precio aunque las alternativas anteriores sigan en el historial. Un precio distinto que entra en vigencia después hace que se vuelva a elegir, aunque ese importe ya se hubiera utilizado antes. En pruebas: 80/85 € en el segundo parte, tercero automático a 255 €, lote automático, siguiente con 90 € exige elección. Otra obra no hereda la elección.
