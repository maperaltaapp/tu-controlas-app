# Certificado acumulado por fecha: prototipo local
**No es una migración lista para desplegar. No se aplica en producción.**

La edición manual anterior cambia la fila original: una prueba sintética pasa de 42.000 € el 24/11 a 61.000 € en ese mismo cierre después de editar otro día. El dato que se sobrescribió antes no puede recuperarse por inferencia.

El prototipo agrega una revisión por guardado y separa el día de corte de la fecha de registro. Un corte lee el último importe acumulado aplicable, no la suma de cierres. Un ajuste posterior, incluso a la baja, no cambia cierres previos; una corrección del mismo corte genera una revisión y conserva la anterior. Los importes anteriores a la primera revisión no se reescriben y la falta de datos no se convierte en cero. No se importan ni concilian certificados de documentos en este prototipo.

Antes del despliegue:
1. El prototipo de servidor V5 agrega la tabla desde la misma consulta y extiende la restauración V4 en una transacción. Falta integrar la lectura, el formato y la verificación de archivo del cliente. El nuevo editor no debe habilitarse si alguna vía de exportación sigue pudiendo producir una V4 que silenciosamente omite las certificaciones. La aplicación publicada sigue en V4.
2. Integrar el editor y la lectura del mismo corte en resumen e historial con pruebas de navegador. Coordinar una transición que impida que un cliente antiguo actualice la antigua fila después de empezar a guardar revisiones y que preserve las obras con certificados documentales.
3. Elegir el tratamiento de correcciones retrospectivas: este prototipo conserva todas las revisiones del mismo día, pero no presenta todavía un selector de revisión en la UI.
4. Verificar permisos de inserción y las invariantes del flujo final. No desplegar este borrador ni sus permisos como están. Revisar la huella de la versión instalada y preparar reversión que no elimine cierres; no revertir si existen datos sin exportarlos y validarlos.
