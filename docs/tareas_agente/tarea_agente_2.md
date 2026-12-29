# Plan — Carga Global con Modal en Todas las Vistas, Validación Previa y Modales Dedicados para Toda Edición

> **Contexto para el agente ejecutor:** Usa la skill `ejecutor-codigo`, lee `contexto.md`, `.agent/rules.md` y `docs/arquitectura.md`. Mantén Clean Code, Vanilla JS modular + Tailwind CDN (**sin React/JSX**) y valida sintaxis local con Node (`vm.Script`). **Prohibido ejecutar `clasp` o `scripts/deploy_completo.ps1`.**

---

## 1. Objetivos Exactos del Plan
1. **Modal de carga (`#processing-modal`) en TODAS las cargas y acciones:**
   - Al iniciar sesión (`enterAuthenticatedApp`), entrar a cualquier pestaña (`navigateTo`), cambiar de sub-pestaña (`Historial` / `Auditoría`), pulsar botones de refresco/filtro (`Actualizar datos`, `Aplicar filtros`, `Buscar`), así como al guardar, editar o eliminar.
   - `#processing-modal` **solo** se cierra cuando los datos reales del backend han llegado y el DOM se ha pintado por completo (`return` en todas las promesas + `requestAnimationFrame`).
2. **Orden inverso obligatorio: Validar PRIMERO, Cargar DESPUÉS:**
   - Toda validación de formulario (incluidos topes de subtipología, descuadres, contraseñas) y toda confirmación interactiva (`#confirm-modal`) ocurren **antes** de abrir `#processing-modal`.
   - Si una respuesta del servidor requiere confirmación adicional (`requiereConfirmacionCascada`, `requiereConfirmacionPartidas`), `#processing-modal` **se cierra por completo** antes de mostrar `#confirm-modal`.
3. **Toda edición en Modal Dedicado (Cero ediciones inline en formularios de alta):**
   - Revisar todo el proyecto: **Presupuestos**, **Partidas/Subtipologías**, **Personas** y **Movimientos de Pago (Historial)** deben abrir un modal propio (`#edit-*-modal`) al pulsar **Editar**, dejando los formularios principales exclusivamente para altas nuevas.

---

## 2. Archivos a Leer y Modificar
- `src/frontend/index.html`
- `src/frontend/view_config.html`
- `src/frontend/view_historial.html`
- `src/frontend/js_core.html`
- `src/frontend/js_resumen_pagos.html`
- `src/frontend/js_historial_config.html`
- `src/backend/PagosService.gs` (asegurar `obtenerMovimientoPago` si aún no estuviera o revisar consistencia)

---

## 3. Tareas Técnicas Detalladas

### 3.1. Carga Global con Modal en Todas las Vistas y Acciones (`js_core.html`, `js_resumen_pagos.html`, `js_historial_config.html`)
1. **En `src/frontend/js_core.html`:**
   - Asegurar `closeAllModals()` que cierre `#confirm-modal`, `#processing-modal` (`resetProcessingModal()`), `#edit-persona-modal`, `#edit-presupuesto-modal`, `#edit-subtipologia-modal` y `#edit-pago-modal`.
   - En `navigateTo(tab)`:
     - Llamar `closeAllModals()`.
     - Para `resumen`, `pagos`, `historial` y `config`, envolver la función de carga correspondiente dentro de `runWithProcessing('Cargando datos...', ...)` (si la función devuelve la `Promise` de carga y renderizado, el modal solo desaparecerá cuando todos los componentes estén cargados y pintados).
     - En `perfil`: actualizar los datos visibles al instante (o recargar si hiciera falta).
2. **En botones de filtro/refresco/sub-pestaña (`js_resumen_pagos.html` y `js_historial_config.html`):**
   - `btn-refresh-resumen`: envolver `cargarVistaResumen()` en `runWithProcessing('Actualizando resumen...', ...)`.
   - `btn-filtrar-historial` y `subtab-btn-pagos`: envolver `cargarHistorialPagos()` en `runWithProcessing('Cargando historial de pagos...', ...)`.
   - `btn-filtrar-auditoria` y `subtab-btn-auditoria`: envolver `cargarAuditoriaUI()` en `runWithProcessing('Cargando auditoría...', ...)`.
   - Verificar que **TODAS** las funciones `cargarVistaResumen()`, `prepararVistaPagos()`, `cargarVistaHistorial()`, `cargarHistorialPagos()`, `cargarAuditoriaUI()` y `cargarVistaConfig()` tienen **`return`** en sus cadenas de promesas y esperan a que el DOM esté actualizado antes de resolver.

### 3.2. Regla "Validar Primero, Cargar Después" (`js_core.html`, `js_resumen_pagos.html`, `js_historial_config.html`)
1. **En `confirmAction(titulo, mensaje)` (`js_core.html`):**
   - Llamar siempre a `resetProcessingModal()` al entrar para garantizar que `#processing-modal` jamás tape un diálogo.
   - Mantener jerarquía estricta: `#edit-*-modal` (`z-40`) < `#confirm-modal` (`z-50`) < `#processing-modal` (`z-[60]`) < `#toast-container` (`z-[70]`).
2. **En todos los formularios (`submit`):**
   - Ejecutar **todas** las validaciones síncronas y diálogos de confirmación (`confirmAction`) **fuera y antes** de `runWithProcessing(...)`.
   - Por ejemplo en `pago-form` y `edit-pago-form`: validar importe > 0, persona válida, cuadre `Total desglose === Importe entregado`, y que ninguna partida normal supere su `pendienteAntes` **antes** de mostrar `#processing-modal`.
   - En `password-form`: validar coincidencia y longitud mínima antes de abrir `#processing-modal`.

### 3.3. Modales Dedicados para TODA Edición del Proyecto
Dejar los formularios inline en `view_config.html` **únicamente para crear nuevos registros** (quitar `pre-id`, `pre-cancel-edit`, `sub-id`, `sub-cancel-edit`, y en `view_config.html` mantener `#persona-form` solo para altas), y crear/verificar un modal dedicado por cada entidad editable:

1. **Modal Editar Presupuesto (`#edit-presupuesto-modal` en `view_config.html` + `js_historial_config.html`):**
   - `z-40`, campos: `#edit-pre-id`, `#edit-pre-nombre`, `#edit-pre-tope`, `#edit-pre-moneda`, `#edit-pre-descripcion`, `#edit-pre-activa` (checkbox opcional), botones `Cancelar` y `Guardar cambios`.
   - `editarPresupuestoUI(id)` abre `#edit-presupuesto-modal` precargado (ya no rellena `#presupuesto-form`).
   - Al guardar: valida campos -> `runWithProcessing('Actualizando presupuesto...', ...)` -> `guardarPresupuesto(...)` -> cierra `#edit-presupuesto-modal` -> `return cargarVistaConfig()`.

2. **Modal Editar Partida / Subtipología (`#edit-subtipologia-modal` en `view_config.html` + `js_historial_config.html`):**
   - `z-40`, campos: `#edit-sub-id`, `#edit-sub-presupuesto` (select), `#edit-sub-nombre`, `#edit-sub-tope`, `#edit-sub-activa`, botones `Cancelar` y `Guardar cambios`.
   - `editarSubtipologiaUI(id)` abre `#edit-subtipologia-modal` precargado (ya no rellena `#subtipologia-form`).
   - Al guardar: valida campos -> `runWithProcessing('Actualizando partida...', ...)` -> `guardarSubtipologia(...)` -> cierra `#edit-subtipologia-modal` -> `return cargarVistaConfig()`.

3. **Modal Editar Persona (`#edit-persona-modal` en `view_config.html` + `js_historial_config.html`):**
   - Verificar que ya opera como modal `z-40`, validando antes de abrir `runWithProcessing`, cerrando el modal tras éxito y esperando `return cargarVistaConfig()` antes de quitar `#processing-modal`.

4. **Modal Editar Pago (`#edit-pago-modal` en `view_historial.html` + `js_historial_config.html`):**
   - En lugar de redirigir al formulario de `Registrar Pago`, al pulsar **Editar** en un movimiento de `Historial`:
     - Abrir `runWithProcessing('Cargando datos del pago...', ...)` para llamar a `obtenerMovimientoPago(AppState.token, movimientoId)`.
     - Al recibir y pintar los datos (persona, fecha, método, concepto, importe total y líneas guardadas por subtipología respetando topes y `Excedente`), cerrar `#processing-modal` y mostrar **`#edit-pago-modal`** (`z-40`).
     - Dentro de `#edit-pago-modal`, aplicar exactamente las mismas reglas de validación de topes por subtipología y cuadre de desglose **antes** de abrir `runWithProcessing('Actualizando pago...', ...)` -> `actualizarPago(...)` -> cerrar `#edit-pago-modal` -> `return cargarHistorialPagos()` (limpiando `AppState.resumenCache = null`).

### 3.4. Validación Local
- Validar sintaxis con Node (`vm.Script`) sobre todos los `.json`, `.gs` y `.html` de `src/`.
- Comprobar que no queden botones `Editar` que rellenen formularios inline en lugar de abrir un modal.

---

## 4. Criterios de Aceptación
- [ ] Al entrar por primera vez a cualquier pestaña, cambiar sub-pestaña, filtrar o actualizar, `#processing-modal` aparece y no desaparece hasta que todos los elementos reales están cargados y visibles en pantalla.
- [ ] Toda validación y confirmación ocurre **antes** de abrir `#processing-modal` (cero solapamientos de spinner sobre validaciones/confirmaciones).
- [ ] **Todas** las acciones `Editar` del proyecto (**Presupuesto**, **Partida/Subtipología**, **Persona**, **Pago**) abren su propio modal dedicado (`#edit-*-modal`), nunca editan inline.
- [ ] Validación sintáctica local con Node en verde.
