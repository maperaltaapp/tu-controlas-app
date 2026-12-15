# BETA-F11: ensayo local de conciliaciones en copias

La copia candidata V6 amplía V5 con los registros de conciliación y sus ajustes.
V4 y V5 se siguen verificando sin atribuirles un historial que su formato no contenía.
El ensayo exporta solo las filas de la sesión, sin importar documentos ni almacenar archivos.
En una recuperación individual se recuperan primero las conciliaciones y luego las revisiones en orden:
se conservan identificadores, fechas, valor previo, valor corregido, referencia y justificante.

```sh
node drafts/test-reconciliation-backup-v6-lab.cjs
```

El ensayo hace un traslado de ida y vuelta de la misma obra en PostgreSQL local y conserva los
datos de un segundo usuario. Verifica también reversión completa, negativa a sobrescribir una
obra con historial y compatibilidad V4/V5. Las dos funciones no tienen permisos públicos ni
de clientes; el ensayo concede acceso exclusivamente dentro de su base efímera.

Este borrador no cambia los botones de la beta, ni activa V6 ni migra Supabase. Tareas restantes:
integrar la extensión en la transacción y recibo de recuperación individual existentes y en
la exportación de la aplicación (incluida la compatibilidad con el formato actualmente desplegado);
validar la misma operación con dos cuentas ficticias en un entorno alojado separado; comprobar
también que la recuperación completa admite V6 sin omitir tablas. Todo cruce de cuentas permanece
bloqueado. No se debe publicar BETA-F11 con V6 incompleto.
