# Reparto de precio cerrado: criterios de entrega

1. Un contrato global puede repartir su importe entre partidas ejecutables de la misma obra en una revisión fechada. Repartir no registra gasto ni modifica revisiones anteriores.
2. Una valoración nueva queda limitada por el importe de la partida y el total del contrato. Solo admite el porcentaje aprobado sobre la base que muestra el formulario. La RPC anterior sigue disponible para tarifas ordinarias, contratos sin repartir y anulaciones, pero no puede grabar una valoración nueva con base de reparto sin confirmar.
3. En Costes directos, **Revisar contratos** muestra el real registrado y el saldo comprometido comprobable. No se inventa el resto de la previsión: requiere introducir los otros costes pendientes de la fila que se desea aplicar, incluido cero explícito. Una factura pendiente de conciliar no se descuenta por segunda vez ni se aplica como previsión. Solo cambia el borrador de Plan actualizado; el guardado normal sigue siendo explícito, preserva Oferta / Plan inicial, compara estado reciente del libro y de los contratos y crea un corte nuevo sin sobrescribir el anterior.
4. Si el servidor aún no ofrece el contexto de contratos, la interfaz no muestra las acciones nuevas y las legacy funcionan. Con SQL activo, una pestaña antigua no puede confirmar una valoración sobre la base equivocada.

## Verificación con datos de prueba

- `npm test`: reglas en céntimos, fechas, históricos, doble cómputo, conciliación y recuperación V4.
- `npm run test:fixed-price-activity-browser` (con Chromium): reparto editable en móvil/PC, valoración al 25% sobre la partida correcta, revisión del saldo, aplicar sin guardar, guardar planilla y volver a leer sus importes.
- Caso de control: venta 150.000 €, contrato 20.000 € (8.000 € reales + 12.000 € pendientes) y otras partidas 107.000 €. Actualizado 127.000 €, beneficio 23.000 €, margen 15,33 % frente a 20,00 % de Oferta y 16,67 % de Plan inicial.

## Orden de despliegue (no ejecutado en producción)

- Confirmar huellas de las tres funciones sustituidas y conservación de la RPC anterior. Validar frontend con y sin la capacidad y ensayar el SQL de forma transaccional en un entorno aislado.
- Publicar primero interfaz compatible con la base anterior. Activar después las funciones de reparto solo con la migración aprobada para el entorno definitivo. No migrar importes anteriores ni usar registros reales para probar. Verificar por lectura que se añadió la capacidad y que la versión anterior sigue disponible.
- Si se tiene que retirar la interfaz tras guardar repartos, mantener las revisiones y las protecciones del servidor; no revertir borrando ni recalculando contratos.
