# Recursos de empresa usados en obras

El historial de la empresa se deriva de las revisiones de Contratos y tarifas, la asignación y su obra. No copia precios ni crea una segunda fuente de verdad. Fecha de vigencia no equivale a ejecución; el historial no cambia el coste de otra obra. Las condiciones con concepto ya vinculado se ven por empresa, recurso, fecha, referencia y obra. Los conceptos activos de la empresa siguen disponibles en el selector de Partes de cualquier obra a la que se asigne.

## Pendiente antes de publicar el flujo completo

- Para una revisión que identifica un recurso no catalogado, preparar una operación atómica que confirme nombre, tipo y unidad, compruebe el catálogo vigente y reutilice su ID cuando coincida. No inferir el tipo desde el precio ni crear un recurso a partir de un total de contrato cerrado.
- Crear o vincular el recurso y guardar la revisión como una sola operación, sin reescribir una asignación con historial o cambiar el concepto de sus tarifas antiguas. Si ya hay condiciones guardadas para otro concepto, mantener su vínculo y tratar el nuevo como otro recurso, sin sobrescribir.
- Probar que guardar contrato/tarifa en una obra permite elegir el recurso en un parte de otra obra con la misma empresa. Ninguna sugerencia indica ejecución, cantidad, precio aplicable ni descuento automático.
- Verificar salida de importación con importes decimales, fecha, unidad, proveedor, revisión única y sin datos duplicados. Confirmar antes de guardar. El PDF escaneado exige lectura manual si no hay texto inequívoco.

## Candidata en pruebas

La edición contextual de una asignación general permite nombrar y tipificar el recurso de una tarifa. En un contrato a precio cerrado el recurso solo se crea si se indica explícitamente y con su propia unidad. El catálogo y la revisión nueva se escriben en la misma transacción; la revisión va en un vínculo independiente para preservar contratos generales e históricos. Si ese recurso ya tiene vínculo activo general en esa obra, el operador abre ese vínculo para revisar su precio. El reintento de la misma revisión devuelve la ya registrada. En otra obra se ofrece el recurso, sin copiar el importe ni la cantidad. SQL aún en borrador, sin ejecutar en Supabase ni publicar.
