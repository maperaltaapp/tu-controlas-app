# Parte diario sin medir el avance (BETA-F9)

Candidato para validar en una base aislada. **No desplegar ni fusionar el cliente hasta que se apruebe esa actualización específica.**

- El parte puede registrar trabajo y recursos con avance vacío. Vacío no significa 0 %. Un 0 % escrito expresamente sí es una medición.
- Si no hay medición, se escribe el parte, no el Gantt ni sus tareas. Una medición anterior ya registrada no se borra al editar; una corrección requiere un porcentaje explícito.
- Cambia una función ya existente (elite_save_daily_activities); no crea tablas, no cambia permisos ni toca registros al instalarse. El archivo SQL exige el cuerpo exacto esperado y aborta si la base no coincide.
- Orden de publicación: comprobar primero la versión instalada de la función en la base de destino, pedir autorización específica, instalar la actualización aprobada y confirmar el resultado; solo entonces publicar un cliente que permita dejar el avance vacío.
- La reversión SQL sirve antes de que se guarden partes nuevos sin avance. Si ya hay alguno, se cancela sin borrar ni rellenar datos. En ese caso se mantiene el servidor compatible y se prepara una corrección hacia delante; no se vuelve al cliente anterior que exigía un porcentaje.
