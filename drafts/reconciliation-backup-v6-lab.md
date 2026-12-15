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

El constructor de ensayo extiende la transacción existente de recuperación individual sin
alterar el SQL de la beta. La transacción admite el expediente antiguo y exige juntas las dos
tablas nuevas; ante una revisión inválida revierte también el alta de la obra. El total que
devuelve incluye todas las filas recuperadas.

Este borrador no cambia los botones de la beta, ni activa V6 ni migra Supabase. Sigue pendiente
integrar el formato en la interfaz, el servicio de exportación y el recibo de confirmación,
y validar el recorrido extremo a extremo con dos cuentas ficticias en un entorno alojado
separado. La recuperación completa de cuenta requiere su propia integración y comprobación
para V6. Todo cruce de cuentas permanece bloqueado. No publicar BETA-F11 con V6 incompleto.
