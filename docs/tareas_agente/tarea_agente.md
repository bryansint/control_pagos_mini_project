# Plan — Sincronización de Modal de Carga, Fix Error al Editar y Modal de Edición de Persona

> **Contexto para el agente ejecutor:** Usa la skill `ejecutor-codigo`, lee `contexto.md`, `.agent/rules.md` y `docs/arquitectura.md`. Modifica únicamente los archivos indicados abajo en `src/`, manteniendo Clean Code, Vanilla JS modular y validación local con Node (`vm.Script`). **Prohibido ejecutar `clasp` o `scripts/deploy_completo.ps1`.**

---

## 1. Causas Exactas Detectadas en el Código

1. **Por qué salta un error al guardar una edición (aunque sí guarda en el Excel):**
   - En `src/backend/SheetsRepo.gs`, `updateSheetRowById()` construye el objeto `updated` usando `values[i][c]` leídos directamente de Google Sheets.
   - Columnas como `FechaAlta` (en `Personas`) o `CreadoEn` (en `Presupuestos`) son devueltas por Google Sheets como **objetos `Date` de JS**.
   - `guardarPersona()` y `guardarPresupuesto()` devuelven ese objeto `updated` al cliente por `google.script.run`. **Google Apps Script no puede serializar objetos `Date`**, por lo que convierte toda la respuesta en `null` para el frontend, provocando el toast rojo `"Error al guardar persona."` aunque la actualización ya se guardó en la hoja.
2. **Por qué `#processing-modal` desaparecía antes de verse el elemento guardado:**
   - Las funciones de recarga (`cargarVistaConfig()`, `cargarHistorialPagos()`, `cargarVistaHistorial()`, `cargarAuditoriaUI()`, `cargarVistaResumen()`, `prepararVistaPagos()`) **no tienen `return`** delante de sus promesas (`Promise.all(...)` / `callServer(...)`), devolviendo `undefined`.
   - `runWithProcessing(...)` recibe `undefined` y oculta `#processing-modal` antes de que lleguen los datos actualizados del Excel y se pinten en el DOM.
3. **Conflicto entre `#processing-modal` y `#confirm-modal`:**
   - En `eliminarPersonaUI` y `eliminarPresupuestoUI`, si hay segunda confirmación (`requiereConfirmacionCascada` / `requiereConfirmacionPartidas`), `confirmAction(...)` se abre debajo de `#processing-modal` (`z-50` vs `z-[60]`).
4. **UX al editar una persona:**
   - Actualmente `Editar` rellena el formulario superior en línea; debe abrir un **modal dedicado de edición de persona** (`#edit-persona-modal`) claro y cómodo.

---

## 2. Archivos a Leer y Modificar
- `src/backend/SheetsRepo.gs`
- `src/frontend/view_config.html`
- `src/frontend/js_core.html`
- `src/frontend/js_historial_config.html`
- `src/frontend/js_resumen_pagos.html`

---

## 3. Tareas Técnicas Detalladas

### 3.1. Backend: Sanitización de `Date` en `SheetsRepo.gs` (Fix error al guardar edición)
- En `src/backend/SheetsRepo.gs`:
  - Añadir helper `sanitizeRowForClient(obj)` (o aplicarlo dentro de `updateSheetRowById` y `buildResponse`) que convierta cualquier propiedad `val instanceof Date` en string legible (`formatDateMadrid(val, 'yyyy-MM-dd HH:mm:ss')`) y elimine `_rowNumber` antes de responder al cliente.
  - En `updateSheetRowById()`: convertir `updated[header]` cuando `values[i][c] instanceof Date` con `formatDateMadrid(values[i][c], 'yyyy-MM-dd HH:mm:ss')`, eliminando para siempre el `null` de `google.script.run` al editar `Personas` o `Presupuestos`.
  - Verificar también `buildResponse(ok, code, message, data)` o `guardarPersona` / `guardarPresupuesto` para garantizar cero objetos `Date` devueltos al frontend.

### 3.2. Frontend: Modal dedicado para Editar Persona (`view_config.html` + `js_historial_config.html`)
- En `src/frontend/view_config.html` (dentro de `#tab-config` o al final del parcial):
  - Crear el modal `#edit-persona-modal` (`hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4`) con formulario `#edit-persona-form`:
    - `input[type=hidden]` `#edit-per-id`
    - `select` `#edit-per-presupuesto` (Presupuesto asignado)
    - `input` `#edit-per-nombre` (obligatorio)
    - `input` `#edit-per-contacto` (opcional)
    - Toggle **Tipo de tope**: botones `#edit-btn-tope-general` (`Del Presupuesto`) y `#edit-btn-tope-manual` (`Tope Manual`), `input[type=hidden]` `#edit-per-tipo-tope`, texto informativo `#edit-per-tope-heredado-info`, y bloque `#edit-per-manual-wrapper` con `#edit-per-objetivo-manual`.
    - `input` `#edit-per-notas` (opcional)
    - Botones `Cancelar` (`#edit-per-cancel`) y `Guardar cambios` (`#edit-per-submit`).
- En `src/frontend/js_historial_config.html`:
  - `editarPersonaUI(id)`: rellena `#edit-persona-form` con los datos de la persona (incluyendo opciones de `#edit-per-presupuesto` y estado del toggle General/Manual) y muestra `#edit-persona-modal`.
  - Al enviar `#edit-persona-form`: cerrar `#edit-persona-modal` o mantenerlo deshabilitado bajo `runWithProcessing('Actualizando participante en el Excel, espera un momento...', ...)`, llamar a `guardarPersona(...)`, verificar `res && res.ok`, mostrar toast de éxito, cerrar `#edit-persona-modal`, limpiar `AppState.resumenCache = null` y hacer `return cargarVistaConfig();` antes de que desaparezca `#processing-modal`.
  - Dejar el formulario superior `#persona-form` dedicado limpiamente al alta rápida de nuevos participantes.

### 3.3. Frontend: Retorno de Promesas y Sincronización Real de `#processing-modal`
1. **Devolver siempre las Promesas en todas las recargas de vista:**
   - En `src/frontend/js_historial_config.html`: añadir `return` en `cargarVistaHistorial()` (incluyendo `return cargarHistorialPagos()` dentro del `.then`), `cargarHistorialPagos()`, `cargarAuditoriaUI()` y `cargarVistaConfig()`.
   - En `src/frontend/js_resumen_pagos.html`: añadir `return` en `cargarVistaResumen()` y `prepararVistaPagos()`.
2. **Esperar al pintado real del DOM antes de ocultar `#processing-modal` (`js_core.html`):**
   - En `runWithProcessing(mensaje, promiseFn)`: tras completar `promiseFn()`, esperar un ciclo de render (`new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); })`) antes de llamar a `hideProcessingModal()`, asegurando que el elemento guardado/editado/eliminado ya esté pintado en pantalla.
3. **Evitar solapamiento entre `#processing-modal` y `#confirm-modal`:**
   - En `eliminarPersonaUI` y `eliminarPresupuestoUI`, resolver la primera llamada fuera de la segunda confirmación o cerrar el procesamiento antes de abrir `confirmAction(...)`, y abrir un nuevo `runWithProcessing` tras confirmar el borrado en cascada.

### 3.4. Validación Local
- Validar sintaxis de todo `src/` con Node (`vm.Script`) simulando `deploy_completo.ps1`.

---

## 4. Criterios de Aceptación
- [ ] Al pulsar **Editar** en una persona se abre el modal `#edit-persona-modal` con todos sus datos precargados.
- [ ] Al guardar la edición de una persona (o de un presupuesto), **no salta ningún error**; devuelve `ok: true`, muestra toast verde y actualiza la lista.
- [ ] `#processing-modal` permanece visible durante todo el guardado/eliminación **y** la recarga completa desde Sheets, desapareciendo solo cuando los elementos actualizados ya son visibles en pantalla.
- [ ] Validación sintáctica local con Node en verde.
