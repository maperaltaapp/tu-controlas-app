# Comprobación individual de una obra V4

En Ajustes → Verificar copia, se selecciona una obra de una copia V4 cuya huella ya se comprobó. Seleccionarla o descargarla para consulta no abre solicitudes. «Comprobar recuperación» vuelve a verificar la misma copia y realiza únicamente lecturas de la obra seleccionada y, si falta, de las revisiones de las empresas vinculadas y el calendario de cuenta. No sube el archivo, escribe ni ofrece un botón para recuperar. Si cambia la selección, la comprobación o la sesión, se descarta la respuesta anterior.

Una obra existente no se sobrescribe y no requiere consultar dependencias. Las coincidencias de empresa y calendario solo acreditan una comprobación básica; no prueban que todas las referencias puedan restaurarse. Los datos de IA vinculados, archivos de consulta y formatos anteriores no pasan por este flujo de recuperación individual. La recuperación de cuenta completa permanece separada.

Para habilitar recuperación: comprobar una capacidad explícita del servidor y mostrar solo entonces una confirmación específica de obra/copia. El servidor debe validar de nuevo que la obra falta y que la copia y dependencias corresponden exactamente al ámbito, cotejar el resultado antes del commit y permitir comprobar un resultado perdido antes de reintentar. No enviar el contenido de otras obras ni realizar sobrescrituras; los documentos externos siguen fuera. Esta rama no incluye ni despliega un endpoint de escritura.

## Ensayo de confirmación, expediente y comprobante

`work-restore-flow-lab.js` no tiene transporte predeterminado. Solo una capacidad explícita de laboratorio, para la misma sesión, habilita la confirmación de obra y huella. El transporte de pruebas recibe solo filas de esa obra, identificadores y revisiones imprescindibles de las dependencias, sin la copia completa, contactos del directorio o excepciones compartidas. Al cancelar, cambiar contexto o caducar no llega una escritura.

El comprobante privado de `work-restore-receipt-lab.sql` y la obra se crean en la misma transacción; si esta revierte, no queda ninguno. La verificación compara identidad, sesión, obra, huella y número de registros. Si no llega la respuesta de escritura, el cliente solo permite comprobar el resultado, no reenviar a ciegas. El ensayo PGlite vuelve a enviar deliberadamente el mismo pedido ya confirmado y obtiene el mismo comprobante sin escribir otra vez. También se ensayan respuesta perdida, rechazo de la huella cambiada, cancelación y ausencia de capacidad en Chromium. Ninguna función de laboratorio se concedió al cliente.

## Revisión privada en servidor, laboratorio

`work-restore-review-lab.sql` comprueba la sesión del contexto autenticado del laboratorio, vincula la revisión a obra/cuenta/sesión/huella, conserva solo metadatos y comprueba la caducidad antes de confirmar. La transacción coteja las revisiones vigentes de las empresas y el calendario bajo el mismo bloqueo de cuenta usado por P2-2. No copia contactos, calendarios ni otras obras.

`test-work-restore-postgres-concurrent.cjs` se ejecutó en PostgreSQL 17.12 desechable por loopback. La segunda conexión esperó el bloqueo y recibió el mismo comprobante, con una única escritura. El cambio de empresa iniciado en otra conexión invalidó la comprobación al confirmarse, antes de recuperar la obra. También se rechazaron calendario cambiado, sesión nueva o caducada y revisiones para otra obra/cuenta. No es una versión publicable: faltan el contrato de acceso real mínimo, enlazar los controles de la app con la transacción y probar las referencias operativas y formatos completos en la candidata; no se concedió acceso a ninguna función ni se modificó producción.
