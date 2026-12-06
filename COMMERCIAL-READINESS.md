# TU CONTROLAS — Control de lanzamiento comercial

**Estado al 06/12/2026: beta web en afinado; NO APTO PARA COMERCIALIZACIÓN.** Play Store está pospuesto por decisión del propietario hasta terminar la beta. La publicación web y los tests correctos no equivalen a autorizar una prueba con clientes ni a cerrar las validaciones físicas.

La fuente de prioridad es el [Plan de cierre V1](https://docs.google.com/spreadsheets/d/13fnzMwmsr6D_sbq9igPaqkXHhBn6SmrGZwSv42YlL1Y/edit). Este archivo resume evidencias y bloqueos; no sustituye el plan ni constituye un aviso legal.

Este registro distingue **código fusionado**, **funciones probadas localmente**, **despliegue público comprobado** y **apto para clientes reales**. Una prueba automatizada en PGlite no certifica que dos usuarios reales no puedan acceder a datos ajenos.

## 1. Infraestructura única TU CONTROLAS: IDENTIDAD PENDIENTE (TC-010)

**Decisión 24/11/2026:** conservar el único proyecto Supabase existente (referencia `vyswxgbbqyffnduhhrvz`) y todos los registros de la cuenta que utiliza TU CONTROLAS diariamente. **NO crear otro proyecto, NO migrar obras, NO borrar datos, NO cambiar las URLs ni las claves del frontend.** El nombre visible histórico «App Obras Elite» debe cambiarse en Supabase Dashboard por «TU CONTROLAS»; no hay acción de renombrado disponible en el conector. Un cambio de nombre visible no exige modificar las tablas técnicas `elite_*`.

**Condiciones de aceptación:** comprobar después del renombrado visual que la referencia del proyecto y los datos permanecen iguales, y que la cuenta entra y trabaja con Tareas, Gantt, Partes e Incidencias sin interrupciones. Inventariar por separado las Edge Functions históricas y adjuntos existentes; no eliminarlos por su nombre. Mantener un solo proyecto Supabase para los múltiples clientes y aplicar RLS comprobada, sin confundir prefijos heredados con aislamiento de usuarios.

**Antes de vender:** habilitar un origen HTTPS exclusivo para clientes, independiente de `maperaltaapp.github.io`, usando el **mismo proyecto Supabase**. El paquete `commercial-build.cjs` excluye el código de subidas pesadas y páginas de correo laboral, aísla el almacenamiento de sesiones y rechaza que se configure otra base. No desplegar a clientes hasta probar permisos A/B, OAuth, restauración, documentos, RGPD y servicio técnico. El proyecto actual no cambia mientras tanto.

## 2. Seguridad de clientes: BLOQUEANTE (TC-008, TC-009, TC-023, TC-029)

Los tests SQL ficticios confirman RLS y rechazos de RPC seleccionadas; no equivalen a una prueba real de una cuenta A contra la B. Algunos procedimientos `SECURITY DEFINER` están permitidos para `authenticated` y necesitan revisión funcional completa. No habilitar acceso administrativo normal a obras ajenas. El propietario técnico de Supabase conserva acceso potencial: documentarlo honestamente.

**Aceptar solo si:** dos cuentas reales *de prueba* no comparten ninguna obra, tarea, contrato, parte, Gantt, coste, URL de documento, mensaje, consulta o archivo; pruebas de altas, lectura, modificación, eliminación, RPC, consultas filtradas, restauración y permisos de administrador. Auditoría de excepciones y acciones sensibles, separación de claves de servicio y controles de costes/abuso.

## 3. Datos y copias: V4 publicada; validación física y A/B pendiente

En **Ajustes → Copias de mis datos** están Exportar mis datos, Verificar copia, Simular recuperación y Recuperar copia. La exportación V4 usa `tc_export_owner_v4` para obtener una instantánea coherente de **23 tablas**, incluidos costes y factor K. La V3 corresponde a 22 tablas. El archivo excluye secretos de autenticación, suscripciones push y documentos originales externos. Las referencias de documentos y metadatos de obra sí forman parte de los datos estructurados exportados.

La descarga es **JSON sin cifrar**. SHA-256 detecta alteraciones accidentales; no acredita identidad del emisor. Tras verificar y descargar, el PR #158 ofrece compartir el mismo archivo mediante un botón si el navegador acepta compartir JSON. Solo abre el selector con una pulsación explícita. No hay OAuth ni envío automático a Drive, y abrir el selector no demuestra que el destino haya guardado el archivo. Comprobar el resultado en el dispositivo y custodiar la copia en un lugar privado.

La recuperación V3/V4 está implementada y disponible para la **misma cuenta vacía**, con validación y confirmación. Verificar y Simular recuperación no escriben datos. Recuperar copia sí realiza la transacción de recuperación. No sustituir la cuenta de origen, alterar el archivo para hacerlo pasar por otra cuenta ni vaciar una cuenta de uso diario para probar.

El ensayo local con PostgreSQL y datos ficticios compara las 23 tablas de A con la copia y verifica B sin cambios, además de rollback y rechazos de cuenta distinta, destino no vacío y usuario anónimo. El PR #155 añadió metadatos de obra y asignaciones retiradas. Estas pruebas no cierran la validación con identidades de ensayo auténticas ni la prueba física Android.

**Criterio de cierre pendiente:** recuperación individual en un entorno de ensayo autorizado, con una cuenta ficticia vacía y evidencia de integridad, referencias y aislamiento de otra cuenta. Probar selector, descarga y recuperación en PC/Android. No crear otro proyecto Supabase ni borrar datos operativos para preparar este ensayo sin una decisión explícita del propietario.

## 4. Documentos: referencias publicadas; permisos y dispositivo por validar

Datos de la obra permite añadir enlaces HTTPS de documentos conservados en Drive/PC/móvil, con nombre y apertura explícita. Valida enlaces sin credenciales y conserva las referencias con la cuenta y obra; no concede acceso a un archivo de Drive ni cambia sus permisos. El propietario del documento debe decidir con quién lo comparte.

El PR #156 retiró las nuevas subidas desde la interfaz. Se aplicaron y comprobaron en producción dos políticas restrictivas que bloquean INSERT/UPDATE en el bucket heredado `elite-work-files`, conservando las políticas anteriores de lectura/borrado. Los adjuntos anteriores permanecen accesibles para su propietario. El paquete comercial retira el acceso al almacén heredado. No se eliminaron archivos ni se migraron documentos a otra cuenta.

El PR #160 añade comprobaciones de cuenta/sesión a listado, firma y apertura de adjuntos antiguos y a ediciones antiguas de obra. Las respuestas tardías no actualizan la siguiente cuenta ni abren un enlace firmado tras cambiar de usuario. Las pruebas de interfaz son ficticias y no sustituyen el ensayo A/B autenticado.

**Criterio de cierre pendiente:** comprobar permisos de los documentos externos y uso físico de enlaces, conservación tras exportar/recuperar e intentos de acceso ajeno. No hay integración automática con todo Drive.

## 5. Operación y producto: BLOQUEANTE

- Acceso estable: comprobar **en navegador y Android físico** credenciales válidas, recuperación por email, cierre de sesión, multi-pestaña, sesiones vencidas y conectividad. Los tests de PR #35 no sustituyen esa prueba.
- Contratación: registrar planes Free/Pago, facturación, impuestos, cancelación, cuotas y límites; sin pasarelas o costes de IA hasta necesitarse. La IA, si llega, pasa por backend con credenciales ocultas y control de consumo.
- Seguridad operativa: límite de uso por cliente, alertas, backups del plan contratado, procedimiento de incidentes, monitorización mínima y restauración comprobada.
- Calidad: escritorio y Android, Gantt, tareas, subcontratas, partes, impresión, conflictos, errores, tiempos de carga y recuperación ante fallos.
- Publicación: prueba de despliegue real, versión y procedimiento de reversión; autorización del propietario tras superar el control TC-054.

## 6. RGPD y condiciones: DOCUMENTACIÓN INICIAL / BLOQUEANTE

El expediente [PRIVACIDAD-RGPD-V1.md](PRIVACIDAD-RGPD-V1.md) documenta registro de tratamientos, aviso y contrato de encargo preliminares, proveedores, retención propuesta, derechos, acceso excepcional y respuesta a brechas. Pendiente identidad jurídica y canal de privacidad, aprobación de plazos y contratos, revisión legal, condiciones del servicio, controles de baja/supresión y verificación técnica A/B. No publicar el aviso con campos pendientes ni comercializar. La IA está fuera de V1.

Consulta el [Plan de cierre V1](https://docs.google.com/spreadsheets/d/13fnzMwmsr6D_sbq9igPaqkXHhBn6SmrGZwSv42YlL1Y/edit). Las pruebas físicas y de dos cuentas distintas en el mismo móvil se documentan en `PRUEBAS-PRIVACIDAD-DOS-CUENTAS.md`; las pruebas de lectura bajo identidad sintética no reemplazan ensayos autenticados reales.

## Regla de decisión

**NO-GO** si falla un bloqueo anterior, aunque GitHub Actions muestre SUCCESS. **GO** únicamente cuando cada punto tenga evidencia, un responsable y una comprobación final reproducible. No usar usuarios u obras reales como banco de pruebas.

Fuentes de referencia: backlog Google Drive «TU CONTROLAS — Mejoras pendientes» y `DEVELOPMENT.md`. Este archivo no contiene secretos ni datos de obras.

## 7. Pendientes concretos antes de cerrar la beta

- Android físico y PC: Gantt, pulsación larga sin menú Google, arrastre, zoom, impresión A3 y navegación. Las pruebas Chromium no acreditan el comportamiento del sistema Android.
- Flujo transversal de partes, tareas y Gantt, incluida desconexión/reintento sin pérdida ni duplicados, con datos ficticios.
- Autenticación real, correo de recuperación, cambios de cuenta, API/RPC y recuperación individual A/B. Una cuenta válida en la interfaz no demuestra aislamiento de todas las funciones.
- Auditoría profunda de funciones privilegiadas según AUD-01. El inventario del 05/12 encontró 17 endpoints autenticados con search_path vacío y sin permiso anónimo; falta verificar la autorización interna de cada función. No retirar permisos a ciegas.
- BETA-F8/F9/F10: completar lo pendiente de interconexión, contratos/tarifas y costes con históricos, conciliación y referencias de alcance. Un vínculo o cantidad prevista no registra ejecución ni gasto.
- Curvas y previsiones: completar reparto por partida y referencia de alcance donde falten. La previsión global actual se representa como punto final sin inventar su reparto temporal.
- Aviso de privacidad, canal de derechos y baja efectiva para la prueba, verificados y revisados. El borrador RGPD conserva campos pendientes y no se publica como aviso vigente.
- Hosting adecuado al uso previsto y revisión de sus condiciones antes de ampliar la prueba. No contratar ni migrar por esta documentación.

Las importaciones avanzadas de costes y el complemento público conservan el alcance y las autorizaciones específicas del plan. No iniciar Play Store, compras, ventas ni publicación del complemento con esta actualización.
