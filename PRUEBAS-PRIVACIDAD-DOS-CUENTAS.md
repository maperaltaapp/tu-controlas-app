# Pruebas de privacidad de TU CONTROLAS con dos cuentas y un solo móvil

**Actualizado al 06/12/2026. Play Store sigue aplazado hasta terminar la beta.**

**Objetivo:** verificar que una cuenta A no puede leer ni modificar datos de B, y viceversa. Estas pruebas ayudan a detectar errores, pero no certifican por sí solas todas las APIs, RPC y operaciones privilegiadas. La comercialización sigue bloqueada hasta completar el control de seguridad y restauración.

## Preparación
- Utilizar **dos cuentas nuevas y distintas de prueba**, creadas con correos controlados por el propietario, nunca cuentas de clientes.
- En el mismo teléfono, abrir `https://maperaltaapp.github.io/tu-controlas-app/` en **Chrome normal para A** y **Firefox para B** (alternativa: Chrome de incógnito, sin cerrar la pestaña durante las comprobaciones). Las sesiones deben tener almacenamiento separado.
- Cada cuenta crea exclusivamente datos ficticios. No introducir nombres reales, precios confidenciales ni documentos.
- En Ajustes → Versión beta, copiar los datos técnicos y registrar además fecha, commit publicado si se conoce, modelo de móvil, navegador y PASS/FAIL de cada paso. La referencia de interfaz no es una versión Android. No incluir contraseñas ni tokens.

## Prueba 1 · Visibilidad
1. En A crear una obra `PRIVACIDAD-A-01` y una tarea `TAREA-A-01`; asignar fecha y añadir una nota ficticia.
2. En B crear `PRIVACIDAD-B-01` y `TAREA-B-01`, con fecha distinta.
3. En B comprobar Panel de Control, Tareas, Gantt, calendario, checklist, partes e historial: no debe aparecer **ningún** dato exclusivo de A. Repetir desde A respecto de B.
4. Los festivos oficiales compartidos sí pueden ser iguales; no son datos privados de cliente.

## Prueba 2 · Sesiones y cambios de cuenta
1. Cerrar sesión de A, recargar Chrome: obras/tareas de A deben desaparecer de pantalla hasta iniciar sesión de nuevo.
2. Iniciar sesión como B en el mismo navegador que antes tenía A: no deben quedar datos de A ni completarse peticiones antiguas con datos de la cuenta previa.
3. Abrir/cerrar la aplicación, recargar y comprobar la sesión vigente y el cambio de cuentas. Repetir A/B y comprobar los errores de red si se pierde la conexión.

## Prueba 3 · Exportaciones
1. En A entrar en **Ajustes → Copias de mis datos → Exportar mis datos** y guardar el JSON de prueba; usar **Verificar copia** sobre ese archivo con A.
2. Con B, seleccionar el archivo exportado por A: **debe rechazarlo por pertenecer a otra cuenta**. No debe subir el archivo ni modificar datos.
3. Hacer el procedimiento inverso con el archivo B. No ejecutar Recuperar copia sobre cuentas de uso diario. Verificar y Simular recuperación no escriben datos; Recuperar copia sí escribe tras sus confirmaciones.

## Prueba 4 · Selector y copia en el dispositivo
1. Después de exportar, si aparece **Guardar o compartir esta copia**, pulsarlo y elegir un destino privado disponible. Si no aparece, usar la descarga normal.
2. Comprobar desde el destino que el archivo existe y volver a abrirlo con Verificar copia en la cuenta de origen. El selector abierto por sí solo no acredita que el archivo se haya guardado.
3. Cancelar el selector y repetir. La descarga debe seguir disponible, sin envío automático ni duplicados causados por doble pulsación.
4. El JSON contiene datos privados sin cifrar. Usar solo datos ficticios y no compartir el archivo ni capturas con terceros.

## Prueba 5 · Avisos del teléfono
1. Solo si se habilitan notificaciones y hay consentimiento, comprobar un aviso con nombre de tarea ficticio.
2. En la pantalla bloqueada debe verse **solo texto genérico**, nunca el nombre de obra/tarea ni la URL privada.
3. Al tocar el aviso debe abrir la aplicación sin revelar detalles de otra cuenta.

## Requisito de seguridad adicional (pendiente para staging)
Un técnico debe probar las llamadas HTTP directas a PostgREST, RPC de escritura, cambios de `user_id`, referencias entre clientes y archivos usando dos tokens de cuentas de ensayo diferentes. **Una interfaz sin datos ajenos no demuestra que la API no los exponga.** Ejecutar en un entorno de ensayo autorizado con datos exclusivamente ficticios y aislamiento verificable. No crear otro proyecto Supabase ni tocar obras reales por seguir esta guía. Si faltan cuentas o un destino vacío autorizado, registrar la prueba como pendiente.

## Resultado y bloqueo
Registrar PASS/FAIL por escenario. Ante un solo FAIL de acceso cruzado, bloquear el lanzamiento y no seguir con cuentas reales. Una prueba de la misma persona en dos navegadores **sirve para verificar la separación**, pero no reemplaza una auditoría técnica externa ni la revisión RGPD.

No publicar capturas que incluyan contraseñas, códigos de recuperación ni tokens de autenticación.

## Recuperación individual · solo en ensayo autorizado

La recuperación V3/V4 está disponible para la misma cuenta vacía. Para probarla hace falta un procedimiento autorizado que deje vacía una cuenta ficticia de ensayo después de verificar su copia y que conserve una segunda cuenta testigo intacta. Esta guía no autoriza borrar cuentas ni datos para preparar la prueba.

El técnico debe comparar cada tabla y vínculo recuperado con el archivo, comprobar la otra cuenta antes/después, repetir rechazo de archivo ajeno y destino no vacío, y verificar reversión completa ante un fallo. Registrar resultados y limitaciones en el Plan de cierre V1. Los ensayos locales automatizados existentes son evidencia complementaria, no sustituyen esta comprobación.
