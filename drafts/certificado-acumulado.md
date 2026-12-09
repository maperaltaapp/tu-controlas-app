# Certificado acumulado por fecha: integración en borrador
**No es una migración lista para desplegar. No se aplica en producción.**

La edición manual anterior cambia la fila original: una prueba sintética pasa de 42.000 € el 24/11 a 61.000 € en ese mismo cierre después de editar otro día. El dato que se sobrescribió antes no puede recuperarse por inferencia.

Se agrega una revisión por guardado y se distingue el día de corte de la fecha de registro. Un corte lee el último importe acumulado aplicable, no la suma de cierres. Un ajuste posterior, incluso a la baja, no cambia cierres previos; una corrección del mismo corte genera una revisión y conserva la anterior. Los importes anteriores a la primera revisión no se reescriben y la falta de datos no se convierte en cero. No se introduce conciliación de facturas ni datos de obras reales.

## Qué contempla el borrador
- SQL local de registro por fecha, revisión esperada, mismo identificador al reintentar y consulta al corte. La prueba conserva 42.000 € en el corte anterior y 61.000 € en el siguiente.
- Copia V5 añade la tabla de 24ª certificaciones junto a las otras 23 y la incluye en la huella SHA-256. El prototipo de servidor recupera ambos formatos; si falla una certificación se revierte también el resto.
- Transición local bloquea editar la certificación con el editor antiguo después del primer cierre fechado. Las exportaciones antiguas V3/V4 deben rechazar una copia que omitiría cierres ya registrados.
- Sin inserción directa por roles de app. Los puntos de entrada públicos conservan modo invocador y la escritura validada está en un esquema dedicado no expuesto por la API; comprobar esa configuración antes de desplegar.
- El editor y las rutas V5 del cliente están en este borrador, desactivados por defecto. El modo de prueba exige tanto el indicador aislado del cliente como la capacidad V5 que se instala después de verificar las rutas y protecciones del servidor. Chromium prueba la edición con fecha, la lectura del mismo corte económico, la descarga V5, la verificación de archivo, la simulación sin escritura y el envío explícito al restaurador. La restauración del servidor se prueba separadamente en PGlite. Una lectura fallida no muestra un importe antiguo como sustituto.

## Antes del despliegue
1. Probar exactamente la cadena aislada en orden: datos de certificación → copia V5 → transición de exportación antigua → escritura por API con inserción directa revocada. Verificar los cuerpos, roles y permisos reales del proyecto respecto a esta versión; los prototipos locales no son una cadena de migración. Revisar también si hay clientes instalados anteriores a V3 que aún puedan exportar datos pasando por otros caminos.
2. Probar conjunto exacto en un entorno separado con V4/V5, clientes antiguos abiertos, escritura concurrente, y restauración en cuenta vacía. La copia V5 debe estar disponible antes de habilitar los nuevos registros en la app.
3. Preparar reversión no destructiva, que no elimine cierres ni active una exportación incompleta. Si ya hay nuevos registros, mantener accesible la lectura/exportación compatible; nunca usar `DROP TABLE` como reversión ordinaria. Revisar permisos finales y tratamiento de documentos importados.
4. Solicitar aprobación específica del conjunto exacto antes de tocar Supabase. No desplegar ni fusionar este borrador por tener pruebas locales aprobadas.
