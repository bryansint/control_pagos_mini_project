# Plan — Limpieza Definitiva de Modales / Portales (Cero Solapamientos)

> **Contexto para el agente ejecutor:** Usa la skill `ejecutor-codigo`, lee `contexto.md`, `.agent/rules.md` y `docs/arquitectura.md`. Modifica únicamente los archivos indicados abajo en `src/frontend/`, manteniendo Clean Code, Vanilla JS modular y validación local con Node (`vm.Script`). **Prohibido ejecutar `clasp` o `scripts/deploy_completo.ps1`.**

---

## 1. Problema Exacto Detectado
En `src/frontend/js_historial_config.html`, tanto `eliminarPersonaUI` como `eliminarPresupuestoUI` invocan `confirmAction(...)` **dentro** de `runWithProcessing(...)` cuando el servidor responde `requiereConfirmacionCascada` o `requiereConfirmacionPartidas`.
- `#processing-modal` tiene `z-[60]` y `#confirm-modal` tiene `z-50`.
- Como `#processing-modal` sigue abierto mientras espera la respuesta de `#confirm-modal`, cubre el diálogo de confirmación e **impide al usuario pulsar "Confirmar" o "Cancelar"**, bloqueando la pantalla por completo.
- Además, `#toast-container` tiene `z-50` (queda por debajo de `#processing-modal`) y no hay una limpieza centralizada de modales al navegar o caducar sesión.

---

## 2. Archivos a Leer y Modificar
- `src/frontend/index.html`
- `src/frontend/view_config.html`
- `src/frontend/view_pagos.html`
- `src/frontend/js_core.html`
- `src/frontend/js_historial_config.html`
- `src/frontend/js_resumen_pagos.html`
- `src/backend/PagosService.gs`

---

## 3. Tareas Técnicas Detalladas

### 3.1. Jerarquía Estricta de Capas (`z-index`)
- En `src/frontend/view_config.html`:
  - `#edit-persona-modal`: `z-40` (modal de formulario).
- En `src/frontend/index.html`:
  - `#confirm-modal`: `z-50` (modal de confirmación).
  - `#processing-modal`: `z-[60]` (overlay bloqueante de espera, **nunca** activo a la vez que `#confirm-modal`).
  - `#toast-container`: **`z-[70]`** (siempre visible por encima de cualquier modal).

### 3.2. Blindaje Estructural en `src/frontend/js_core.html`
1. **Control seguro de `#processing-modal`:**
   - Añadir `resetProcessingModal()` que ponga `processingCount = 0` y añada `hidden` a `#processing-modal`.
   - En `confirmAction(titulo, mensaje)`:
     - **Antes** de mostrar `#confirm-modal`, asegurar que `#processing-modal` quede oculto (`resetProcessingModal()`), garantizando por diseño que **jamás** pueda haber un spinner bloqueante encima de una confirmación interactiva.
     - Soportar también tecla `Escape` o clic fuera si se desea cancelar limpiamente (removiendo listeners en `cleanup`).
2. **Limpieza global de portales/modales (`closeAllModals()`):**
   - Crear helper `closeAllModals()` que oculte `#confirm-modal`, `#processing-modal` (`resetProcessingModal()`) y cualquier modal de vista como `#edit-persona-modal`.
   - Llamar `closeAllModals()` en `handleSessionExpired()` y al cambiar de pestaña en `navigateTo(tab)`.

### 3.3. Corregir Flujos de Eliminación en Cascada (`src/frontend/js_historial_config.html`)
Refactorizar `eliminarPersonaUI(id)` y `eliminarPresupuestoUI(id)` para **NO** anidar `confirmAction` dentro de `runWithProcessing`:

1. **`eliminarPersonaUI(id)`:**
   - Paso 1: `confirmAction('Eliminar participante', ...)` -> si confirma:
   - Paso 2: `runWithProcessing('Eliminando participante del Excel...', () => callServer('eliminarPersona', AppState.token, id, false))` **termina y devuelve `res`** (cerrando `#processing-modal` automáticamente en `.finally`).
   - Paso 3 (fuera de `runWithProcessing`):
     - Si `res && !res.ok && res.data && res.data.requiereConfirmacionCascada`:
       - Abrir `confirmAction('Participante con pagos', res.message)`.
       - Si el usuario confirma, lanzar **un nuevo** `runWithProcessing('Eliminando participante y sus pagos del Excel...', ...)` llamando a `eliminarPersona(AppState.token, id, true)` + `return cargarVistaConfig()`.
     - Si `res && res.ok`: mostrar toast de éxito y recargar bajo `runWithProcessing` (o incluir la recarga en el paso 2 antes de cerrar, devolviendo `res` tras `cargarVistaConfig()` solo cuando `res.ok`!).
       - *Forma más limpia (una sola apertura de modal si no hay cascada):*
         ```javascript
         runWithProcessing('Eliminando participante del Excel...', function () {
           return callServer('eliminarPersona', AppState.token, id, false).then(function (res) {
             if (res && res.ok) {
               showToast('success', 'Participante eliminado.');
               AppState.resumenCache = null;
               return cargarVistaConfig().then(function () { return null; });
             }
             return res;
           });
         }).then(function (pendingRes) {
           if (pendingRes && !pendingRes.ok && pendingRes.data && pendingRes.data.requiereConfirmacionCascada) {
             return confirmAction('Participante con pagos', pendingRes.message).then(function (okCascada) {
               if (!okCascada) { return; }
               return runWithProcessing('Eliminando participante y pagos del Excel...', function () {
                 return callServer('eliminarPersona', AppState.token, id, true).then(function (res2) {
                   if (!res2 || !res2.ok) {
                     showToast('error', (res2 && res2.message) || 'No se pudo eliminar.');
                     return;
                   }
                   showToast('success', 'Participante y pagos eliminados.');
                   AppState.resumenCache = null;
                   return cargarVistaConfig();
                 });
               });
             });
           }
           if (pendingRes && !pendingRes.ok) {
             showToast('error', pendingRes.message || 'No se pudo eliminar.');
           }
         });
         ```
2. **`eliminarPresupuestoUI(id)`:**
   - Aplicar **exactamente el mismo patrón desacoplado** (extraer helper genérico si ayuda a evitar duplicación, cumpliendo Clean Code): si `res.data.requiereConfirmacionPartidas`, cerrar el primer `runWithProcessing`, mostrar `confirmAction('Presupuesto con partidas', ...)` completamente libre, y solo si confirma lanzar el segundo `runWithProcessing` para `eliminarPresupuesto(..., true)` + `cargarVistaConfig()`.

### 3.4. Revisar Resto de Portales / Modales
- Verificar `eliminarSubtipologiaUI(id)` y `eliminarMovimientoUI(movimientoId)`: ambos confirman primero con `confirmAction` y luego ejecutan un único `runWithProcessing` (sin confirmaciones anidadas dentro).
- Verificar `#edit-persona-modal`: al abrir `runWithProcessing` al guardar cambios, `#processing-modal` (`z-[60]`) queda por encima de `#edit-persona-modal` (`z-40`), y al terminar con éxito cierra `#edit-persona-modal` y recarga `cargarVistaConfig()` antes de ocultar `#processing-modal`.

### 3.5. Control Estricto de Topes por Subtipología, Coherencia de Desglose y Recuperación al Editar (`PagosService.gs`, `view_pagos.html`, `js_resumen_pagos.html`, `js_historial_config.html`)

#### Problema actual detectado en `Registrar Pago` / `Editar Pago`
1. **No respeta el tope de cada subtipología al editar manualmente:** Si `2. comida` ya tiene `Pendiente previo: 0,00 €` (su tope ya está cubierto) y el usuario escribe `4000` en `2. comida`, la UI no avisa ni protege el tope, provocando además que `Total desglose` suba a `8000,00 €` mientras `Importe entregado (€)` sigue en `4000` y el backend lo guarde si coincidieran.
2. **Al editar un movimiento desde `Historial` (`editarMovimientoUI`):** solo pasa el importe de una línea (en lugar del total del movimiento) y luego llama a `programarPreviewPago()`, que **recalcula desde cero** en vez de recuperar exactamente cómo estaba distribuido ese ticket/movimiento entre subtipologías.

#### Solución a implementar
1. **Backend (`src/backend/PagosService.gs`):**
   - **Validación estricta de tope por subtipología en `registrarPago` y `actualizarPago`:**
     - Al validar `distribucionCustom`, calcular el `pendienteAntes` real de cada partida normal del presupuesto (en `actualizarPago`, excluyendo las filas del propio `movimientoId` que se está editando).
     - Para toda partida normal (`!esExcedente`), **rechazar** con `VALIDATION_ERROR` si `linea.importe > pendienteAntes + 0.01`, indicando exactamente qué partida excede su tope y cuál es el máximo permitido (`pendienteAntes`). Solo `Excedente` puede recibir sobrante por encima del tope de las partidas.
   - **Nuevo endpoint `obtenerMovimientoPago(token, movimientoId)`:**
     - Devuelve el movimiento completo: `idMovimiento`, `idPersona`, `importeTotal` (suma de todas sus líneas), `fechaPago`, `metodoPago`, `concepto` y `lineas` con **la distribución exacta guardada** en cada subtipología + su `pendienteAntes` real (excluyendo ese `movimientoId`), incluyendo `Excedente` si tiene importe o si aplica.
2. **Frontend — Recuperar distribución exacta al editar (`js_historial_config.html` + `js_resumen_pagos.html`):**
   - En `editarMovimientoUI(movimientoId)`: llamar a `obtenerMovimientoPago(AppState.token, movimientoId)` bajo `runWithProcessing('Cargando distribución del pago...', ...)` y pintar en `Registrar Pago` el `importeTotal` real del ticket y **exactamente las líneas/importes guardados** en cada subtipología (sin machacarlos con un recálculo automático).
3. **Frontend — Protección de tope por subtipología y decisión interactiva (`view_pagos.html` + `js_resumen_pagos.html`):**
   - Al editar el input de una **partida normal** (`!esExcedente`) en la vista previa:
     - Si el usuario introduce `val > l.pendienteAntes` (por ejemplo `4000` en `comida` cuando su pendiente es `0,00 €` o `50,00 €`):
       - **Avisar inmediatamente** (con un diálogo claro / `#confirm-modal` o banner interactivo de decisión, **nunca** bajo `#processing-modal`) informando: *"La partida '<nombre>' ya ha cubierto su tope (máximo pendiente: <pendienteAntes> €). ¿Cómo quieres gestionar los <exceso> € restantes?"*:
         1. **Enviar exceso a `Excedente` (Recomendado):** limita la partida a `l.pendienteAntes`, suma el exceso a la fila `Excedente` (creándola en la vista previa si no existía) y mantiene `Total desglose` cuadrado con `Importe entregado`.
         2. **Cancelar cambio / ajustar manualmente el `Importe entregado`:** revierte esa caja al valor válido anterior (o si el usuario quiere cambiar el total entregado del ticket, le deja ajustar `#pago-importe` y recalcular).
   - **Coherencia permanente `Total desglose` vs `Importe entregado (€)`:**
     - Mostrar claramente junto a `Total desglose` si coincide (`Cuadrado: X €`) o si hay diferencia (`Descuadre: faltan/sobran X €`).
     - Incluir dos botones rápidos junto al total del desglose cuando haya diferencia:
       - **`Ajustar "Importe entregado" a <Total desglose>`** (por si el usuario quiere cambiar el precio total entregado al nuevo reparto válido).
       - **`Recalcular reparto automático`** (vuelve a distribuir `Importe entregado` por prioridad + `Excedente`).
     - **Deshabilitar el botón `Confirmar y Registrar Pago`** (o impedir envío con mensaje claro) si `Math.abs(sumaDesglose - importeEntregado) > 0.01` o si alguna partida normal supera su `pendienteAntes`.

### 3.6. Validación Local
- Ejecutar validación sintáctica con Node (`vm.Script`) sobre todo `src/`.

---

## 4. Criterios de Aceptación
- [ ] Al eliminar una persona con pagos o un presupuesto con partidas, el primer spinner desaparece por completo antes de mostrar el segundo `#confirm-modal` (100% clickable, cero bloqueos).
- [ ] `#toast-container` (`z-[70]`) siempre es visible encima de cualquier modal.
- [ ] Cambiar de pestaña o caducar sesión cierra cualquier modal abierto (`closeAllModals()`).
- [ ] Ninguna partida normal permite guardar ni asignar más dinero que su pendiente/tope; si el usuario mete de más, el sistema avisa que ya alcanzó su tope y pregunta si enviarlo a `Excedente` o corregir el importe total.
- [ ] Al editar un pago desde `Historial`, se recupera el `importeTotal` completo y la distribución exacta por subtipología guardada en ese movimiento.
- [ ] `Total desglose` nunca se envía descuadrado respecto a `Importe entregado (€)`.
- [ ] Validación sintáctica local con Node en verde.
