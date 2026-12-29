# Plan de Correcciones Críticas y Mejoras UX — Auditoría, Eliminación, Resumen y Modal de Carga

> **Contexto para el agente ejecutor:** Usa la skill `ejecutor-codigo`, lee `contexto.md`, `.agent/rules.md`, `docs/arquitectura.md` y `docs/funcional_tecnico.md` antes de editar. Mantén Clean Code, Vanilla JS modular + Tailwind CDN (**sin React/JSX**) y valida sintaxis local con Node (`vm.Script`). **Prohibido ejecutar `clasp` o `scripts/deploy_completo.ps1`.**

---

## Diagnóstico de los Fallos Reportados

1. **`"Persona no encontrada."` al eliminar + retraso en UI:**
   - Al confirmar una eliminación (o guardar/editar), el frontend **no bloquea la pantalla** mientras Apps Script escribe en Sheets (`~1–2 s`). Un segundo clic o acción concurrente lanza una segunda petición cuando la primera ya borró el registro, provocando `"Persona no encontrada."` mientras la primera termina de refrescar la tabla.
   - Además, `eliminarPresupuesto()` obliga a borrar manualmente todas las partidas/subtipologías del presupuesto una a una aunque ya no tenga personas ni pagos.
2. **`"No se pudo cargar la auditoría."` en `Historial > Auditoría`:**
   - Google Sheets convierte automáticamente `Fecha` y `Hora` de la hoja `Auditoria` en objetos `Date` al leer con `getValues()`.
   - `listarAuditoria()` en `src/backend/AuditService.gs` devuelve esas filas sin convertir los `Date` a `string`. **`google.script.run` no serializa objetos `Date`** y entrega `null` al frontend, disparando el toast de error.
3. **`Resumen del Viaje`:**
   - Actualmente muestra una tarjeta grupal *"Progreso por Subtipología"* que no aporta valor; el desglose de subtipologías debe ser **individual por cada persona** para ver cómo se ha dividido su presupuesto según lo que ha ido pagando.
4. **Falta de indicador bloqueante durante escrituras al Excel:**
   - Se necesita un modal bloqueante mientras se guarda, edita o elimina para impedir acciones simultáneas o dobles clics hasta finalizar la operación en Google Sheets.

---

## Fase 1 — Backend: Serialización de Fechas (Fix Auditoría) y Mejora de Eliminación

### Archivos a leer/modificar
- `src/backend/SheetsRepo.gs`
- `src/backend/AuditService.gs`
- `src/backend/PersonasService.gs`
- `src/backend/PagosService.gs`
- `src/backend/ConfigService.gs`

### Tareas
1. **Helper de serialización segura de fechas en `src/backend/SheetsRepo.gs`:**
   - Añadir `serializeSheetDate(value, pattern)`:
     - Si `value instanceof Date`, devolver `formatDateMadrid(value, pattern)`.
     - En caso contrario, devolver `String(value || '').trim()`.
   - Asegurar en `deleteSheetRowById` comparación limpia `String(rows[i][idColName] || '').trim() === String(idValue).trim()`.
2. **Corregir `listarAuditoria` en `src/backend/AuditService.gs`:**
   - Mapear cada evento antes de ordenar y devolver, convirtiendo todos los campos a tipos primitivos serializables:
     - `ID_Evento: String(ev.ID_Evento || '')`
     - `Fecha: serializeSheetDate(ev.Fecha, 'yyyy-MM-dd')`
     - `Hora: serializeSheetDate(ev.Hora, 'HH:mm:ss')`
     - `Actor: String(ev.Actor || '')`
     - `Accion: String(ev.Accion || '')`
     - `Entidad: String(ev.Entidad || '')`
     - `ID_Entidad: String(ev.ID_Entidad || '')`
     - `Detalle: String(ev.Detalle || '')`
   - Ordenar por `tsB.localeCompare(tsA)` usando `Fecha + ' ' + Hora` ya convertidos a string.
   - Asegurar que ningún objeto `Date` crudo ni `_rowNumber` innecesario viaje por `google.script.run`.
3. **Blindar también fechas en `PersonasService.gs` y `PagosService.gs`:**
   - En `PersonasService.gs` (`listarPersonasResumen`): formatear `FechaAlta` con `serializeSheetDate(p.FechaAlta, 'yyyy-MM-dd HH:mm:ss')`.
   - En `PagosService.gs` (`listarHistorialPagos`): formatear `fechaHoraRegistro` con `serializeSheetDate(p.FechaHoraRegistro, 'yyyy-MM-dd HH:mm:ss')` y `fechaPago` con `serializeSheetDate(p.FechaPago, 'yyyy-MM-dd')`.
4. **Simplificar eliminación de presupuestos sin personas ni pagos (`src/backend/ConfigService.gs`):**
   - Actualizar `eliminarPresupuesto(token, presupuestoId, forzarPartidas)`:
     - Sigue bloqueando si existen **personas** o **pagos** vinculados a `presupuestoId`.
     - Si **no** hay personas ni pagos pero sí hay partidas/subtipologías asociadas:
       - Si `!forzarPartidas`, devolver `requiereConfirmacionPartidas: true` indicando cuántas partidas se eliminarán junto al presupuesto.
       - Si `forzarPartidas === true`, eliminar en cascada esas partidas (de abajo hacia arriba) y el presupuesto bajo `withScriptLock`, registrando el snapshot completo en `Auditoria`.

---

## Fase 2 — Frontend: Modal Bloqueante de Procesamiento y Control de Concurrencia

### Archivos a leer/modificar
- `src/frontend/index.html`
- `src/frontend/js_core.html`
- `src/frontend/js_historial_config.html`
- `src/frontend/js_resumen_pagos.html`

### Tareas
1. **Crear modal bloqueante `#processing-modal` en `src/frontend/index.html`:**
   - Overlay de pantalla completa (`z-[60]`, fondo `bg-slate-900/50 backdrop-blur-xs`, `hidden` por defecto) que intercepta todos los clics para evitar cualquier edición o doble clic mientras Apps Script opera sobre el Excel.
   - Contenido centrado con spinner animado y texto dinámico `#processing-modal-message` (por defecto: `"Procesando gestión en el Excel, espera un momento..."`).
2. **Helpers globales en `src/frontend/js_core.html`:**
   - `showProcessingModal(mensaje)` y `hideProcessingModal()` con contador de operaciones activas (para que no se cierre prematuramente si encadena guardado + recarga de vista).
   - Opcionalmente soportar `callServerWithLock(mensajeCarga, methodName, ...args)` (o `runWithProcessing(mensaje, promiseFn)`) para envolver limpiamente toda operación de escritura/borrado/reordenamiento sin duplicar código `try/finally`.
3. **Aplicar bloqueo visual en TODAS las gestiones contra el Excel:**
   - En `js_historial_config.html`:
     - Guardar / editar / eliminar **Presupuesto** (incluyendo el nuevo flujo de confirmación en cascada si tiene partidas sin pagos).
     - Guardar / editar / eliminar / reordenar prioridad de **Partida/Subtipología**.
     - Guardar / editar / eliminar **Persona**.
     - Cambiar contraseña en **Mi Perfil**.
   - En `js_resumen_pagos.html`:
     - Registrar **Pago** (`"Registrando pago en el Excel, espera un momento..."`).
   - En `js_historial_config.html` (Historial):
     - Eliminar movimiento de pago (`"Eliminando movimiento del Excel, espera un momento..."`).
   - Garantizar que `hideProcessingModal()` se ejecute siempre en `.finally(...)` tras terminar también la recarga de datos (`cargarVistaConfig()`, `cargarVistaResumen()`, `cargarHistorialPagos()`), de modo que la lista en pantalla ya esté actualizada cuando el usuario recupere el control.

---

## Fase 3 — Rediseño de `Resumen del Viaje` (Sin Subtipologías Globales, Desglose por Persona)

### Archivos a leer/modificar
- `src/frontend/view_resumen.html`
- `src/frontend/js_resumen_pagos.html`

### Tareas
1. **Limpiar `src/frontend/view_resumen.html`:**
   - **Eliminar** el bloque `<div ...>Progreso por Subtipología</div>` (`#resumen-subtipologias`).
   - Mantener los 4 **KPIs globales** (`Recaudado Total`, `Objetivo Grupo`, `Pendiente Total`, `Participantes`) y la tarjeta de **Participantes** con su buscador.
2. **Mejorar el desglose individual en `src/frontend/js_resumen_pagos.html`:**
   - En `renderResumen(data)`: quitar el renderizado de `#resumen-subtipologias`.
   - En `renderListaPersonasResumen(personas, moneda)`:
     - Mostrar claramente para cada persona su **Presupuesto**, **Objetivo**, **Pagado**, **Falta** y barra de progreso.
     - Para cada persona (y especialmente visible/destacado si `p.TotalPagado > 0`), mostrar su **desglose individual de cómo se ha dividido su presupuesto** entre sus partidas/subtipologías (ej. nombre de partida, `pagado / tope`, y cuánto falta en esa partida, con barra/indicador limpio; si todavía no ha pagado nada, indicarlo brevemente o mantener el desglose colapsado).

---

## Fase 4 — QA Local y Sincronización Documental

1. Ejecutar validación sintáctica con Node (`vm.Script`) sobre todo `src/`.
2. Verificar Clean Code (sin variables sin usar, sin código muerto, sin React/JSX).
3. Actualizar `docs/funcional_tecnico.md` y `contexto.md` si cambia algún detalle de contrato.

### Criterios de Aceptación Globales
- [ ] `Historial > Auditoría` carga todos los eventos con fecha y hora exacta sin error.
- [ ] Al crear, editar o eliminar cualquier registro aparece el modal bloqueante hasta terminar y recargar la lista (imposible disparar doble clic o `"Persona no encontrada."`).
- [ ] Si un presupuesto no tiene personas ni pagos, permite confirmar el borrado junto con sus partidas vacías.
- [ ] `Resumen del Viaje` muestra el estado de todas las personas y el desglose individual de cómo se ha dividido su presupuesto (sin bloque grupal de subtipologías).
- [ ] Validación sintáctica local con Node en verde.
