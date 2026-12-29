# Plan 2 — Gestión Controlada de Excedentes, Pagos sin Partidas / Por Encima del Tope y Edición de Ingresos

> **Contexto para el agente ejecutor:** Usa la skill `ejecutor-codigo`, lee `contexto.md`, `.agent/rules.md`, `docs/arquitectura.md` y `docs/funcional_tecnico.md` antes de editar. Mantén Clean Code, Vanilla JS modular + Tailwind CDN (**sin React/JSX**) y valida sintaxis local con Node (`vm.Script`). **Prohibido ejecutar `clasp` o `scripts/deploy_completo.ps1`.**

---

## 1. Problema Actual
1. Si un presupuesto **aún no tiene subtipologías/partidas** creadas, `calcularDistribucionAutomatica()` lanza un error y **impide registrar cualquier ingreso**.
2. Si un pago supera el pendiente de las partidas configuradas (ej. `billetes` tiene tope `12 €` y la persona entrega `100 €`, o incluso supera el tope total de `500 €` del presupuesto):
   - Actualmente el sobrante (`88 €`) se suma a la última partida (`billetes`), distorsionando lo pagado en `billetes` en lugar de aislarlo en una partida propia de **`Excedente`**.
   - Además, el usuario debe poder elegir si el sistema crea/usa automáticamente la subtipología **`Excedente`** o si prefiere crear/asignar otra manualmente, viendo siempre un aviso claro cuando hay exceso respecto a partidas o respecto al tope total de la persona.
3. En el frontend de `Historial`, existe `Eliminar` pero no está conectado un botón **Editar** para corregir un ingreso registrado (aunque `actualizarPago` ya existe en `PagosService.gs`).

---

## 2. Solución Propuesta (Simple, Sencilla y Controlada)
1. **Partida especial automática `Excedente` por presupuesto:**
   - Nombre estándar: `Excedente` (`TopePorPersona = 0`, `Prioridad = 999` o última, `Activa = true`).
   - En el reparto automático, siempre se cubren primero las partidas normales por prioridad (`1, 2, 3...`).
   - Todo importe sobrante (`restante > 0`), tanto si faltan partidas por crear como si se ha superado el pendiente de las partidas existentes o el tope total del presupuesto, **se dirige a `Excedente`** (creando automáticamente la partida `Excedente` en `Subtipologias` para ese presupuesto al guardar el pago si aún no existe).
   - **Opción explícita en UI:** En `Registrar Pago`, cuando haya excedente, se muestra un banner informativo claro:
     - Indica el importe excedente respecto a partidas y, si aplica, cuánto supera el tope objetivo de la persona (`+X € sobre el tope`).
     - Ofrece un selector/checkbox claro (marcado por defecto): **"Asignar excedente automáticamente a la subtipología `Excedente` (se creará si no existe)"**, más un enlace/nota por si el usuario prefiere ir a crear una nueva subtipología personalizada en `Configuración Pagos > Presupuestos` o ajustar manualmente los importes en la vista previa.
2. **Suma limpia en totales y estado de la persona:**
   - `TotalPagado` suma todas las filas de `Pagos` (incluidas las de `Excedente`).
   - Si la persona supera su `ObjetivoAplicado` (ej. tope `500 €` y pagó `600 €`), `Faltante` es `0,00 €` y `Excedente` es `100,00 €`, mostrado con un badge claro en `Resumen` y en `Registrar Pago`.

---

## 3. Tareas Técnicas Detalladas

### 3.1. Backend: `src/backend/ConfigService.gs` y `src/backend/PagosService.gs`
1. **Identificación y creación automática controlada de `Excedente` (`PagosService.gs` / `ConfigService.gs`):**
   - Definir constante `NOMBRE_SUBTIPOLOGIA_EXCEDENTE = 'Excedente'` en `Config.gs`.
   - Crear helper `asegurarSubtipologiaExcedente_(presupuestoId, actor)` (solo se llama bajo `withScriptLock` al registrar/actualizar un pago cuando realmente hay línea hacia `'__AUTO_EXCEDENTE__'`):
     - Busca en `Subtipologias` si ya existe una partida activa con `ID_Presupuesto === presupuestoId` y `Nombre` igual a `'Excedente'` (case-insensitive).
     - Si existe, devuelve su `ID`.
     - Si no existe, la crea automáticamente con `ID: 'SUB_' + ...`, `ID_Presupuesto: presupuestoId`, `Nombre: 'Excedente'`, `TopePorPersona: 0`, `Prioridad: 999`, `Activa: true`, y registra evento `INSERT` en `Auditoria` (actor: usuario o `'sistema'`).
2. **Actualizar `calcularDistribucionAutomatica(personaId, importe)` en `src/backend/PagosService.gs`:**
   - Separar las subtipologías activas del presupuesto en:
     - `partidasNormales`: todas excepto `Excedente`, ordenadas por `Prioridad` ascendente.
     - `partidaExcedente`: la partida `Excedente` si ya existe en ese presupuesto.
   - **No lanzar error si `partidasNormales.length === 0`**: si no hay partidas aún, todo el `importe` pasa a `restante` (`excedente`).
   - Repartir `importe` primero entre `partidasNormales` según su `pendiente` (`TopePorPersona - yaPagado`).
   - Si queda `restante > 0`:
     - Añadir una línea en la vista previa para `Excedente` (`idSubtipologia: partidaExcedente ? partidaExcedente.ID : '__AUTO_EXCEDENTE__'`, `nombre: 'Excedente'`, `esExcedente: true`, `crearaAutomaticamente: !partidaExcedente`, `importe: restante`).
   - Calcular también si el nuevo total acumulado (`totalPagadoActual + importe`) supera `objetivoAplicado` de la persona (según `TipoTope`: `TopeTotal` del presupuesto o `ObjetivoManual`):
     - Devolver en la respuesta de `previsualizarDistribucion`:
       - `hayExcedentePartidas` (`boolean`) y `importeExcedentePartidas` (`number`)
       - `superaTopePersona` (`boolean`), `objetivoPersona` (`number`), `nuevoTotalPersona` (`number`), `excesoSobreTopePersona` (`number`)
       - `crearaSubtipologiaExcedente` (`boolean`)
       - `mensajeExcedente` (`string` claro explicando la situación).
3. **Actualizar `registrarPago` y `actualizarPago` en `src/backend/PagosService.gs`:**
   - Permitir que `distribucionCustom` o el reparto automático incluyan la línea con `idSubtipologia === '__AUTO_EXCEDENTE__'`.
   - Antes de insertar las filas en `Pagos`, si alguna línea con `importe > 0` tiene `idSubtipologia === '__AUTO_EXCEDENTE__'`, llamar a `asegurarSubtipologiaExcedente_(presupuestoId, auth.usuario)` y reemplazar `'__AUTO_EXCEDENTE__'` por el `ID` real recién creado/encontrado.
   - Mantener la validación de que la suma del desglose coincida con `importeTotal` (tolerancia `0.01`) y permitir registrar importes por encima del tope sin bloquear.
4. **Ajuste en `src/backend/ConfigService.gs` y `src/backend/PersonasService.gs`:**
   - En `reordenarPrioridades`: mantener `'Excedente'` al final (ej. `Prioridad = 999`) o permitir editar/verla claramente marcada como partida de excedentes en `Configuración Pagos > Presupuestos` (sin impedir que existan partidas normales `1, 2, 3...`).
   - En `PersonasService.gs` (`listarPersonasResumen`): cuando `p.Excedente > 0`, asegurarse de que quede reflejado en el resumen; en el desglose individual, mostrar `Excedente` como saldo acumulado sin tope fijo (ej. `Pagado: 88,00 € (Excedente)` en vez de `88,00 € / 0,00 €`).

### 3.2. Frontend: `view_pagos.html`, `js_resumen_pagos.html`, `view_resumen.html`, `view_historial.html`, `js_historial_config.html`
1. **En `Registrar Pago` (`view_pagos.html` + `js_resumen_pagos.html`):**
   - Permitir registrar pagos incluso si el presupuesto aún no tiene partidas normales (no bloquear el formulario si existe persona y presupuesto).
   - Cuando `previsualizarDistribucion` devuelva `hayExcedentePartidas` o `superaTopePersona`:
     - Mostrar un banner claro de advertencia informativa (ámbar/azul, **no bloqueante**) explicando:
       - Si supera el tope de la persona: *"Con este ingreso, `<Nombre>` acumulará `<nuevoTotal>` (supera su tope de `<objetivo>` en `+<exceso>`)."*
       - Si hay sobrante respecto a partidas: *"Sobran `<importeExcedentePartidas>` sin asignar a partidas específicas. Se enviarán automáticamente a la subtipología `Excedente` (se creará automáticamente si no existe), o puedes crear otra subtipología en Configuración Pagos o editar los importes manualmente."*
     - Mostrar la línea de `Excedente` claramente etiquetada (`Badge: Automática / Excedente`) con su caja numérica editable igual que el resto de partidas.
     - Incluir un botón/enlace rápido discreto junto al aviso: *"Crear nueva subtipología en Presupuestos"* por si el usuario prefiere ir a crear una partida específica antes de confirmar.
2. **En `Resumen` (`js_resumen_pagos.html`):**
   - Si `p.Excedente > 0`, mostrar badge verde/azul **`Excedente: +XX,XX €`** junto a `Falta: 0,00 €`.
   - En el desglose por partidas de cada persona, si la partida es `Excedente` (`tope === 0`), mostrar `"Excedente acumulado: XX,XX €"` en lugar de `"XX,XX € / 0,00 €"`.
3. **Edición de ingresos en `Historial` (`view_historial.html` + `js_historial_config.html`):**
   - Añadir botón **Editar** junto a **Eliminar** en cada movimiento del historial (con modal o redirección precargada al formulario de pago en modo edición llamando a `actualizarPago(token, movimientoId, payload)` bajo el modal bloqueante `#processing-modal`), para poder editar el importe, fecha, método, concepto o reparto de un ingreso ya registrado.

### 3.3. QA Local y Sincronización Documental
- Validar sintaxis con Node (`vm.Script`) en todo `src/`.
- Actualizar `docs/funcional_tecnico.md` y `contexto.md` si se añade cualquier parámetro o endpoint nuevo.

---

## 4. Criterios de Aceptación
- [ ] Es posible registrar un pago para una persona aunque su presupuesto tenga **0 partidas configuradas** (se crea automáticamente `Excedente` y suma en el total de la persona).
- [ ] Si un ingreso supera el pendiente de las partidas (ej. `billetes = 12 €`, ingreso `100 €`), `12 €` van a `billetes` y `88 €` van automáticamente a `Excedente` sin alterar el importe de `billetes`.
- [ ] Si el ingreso supera el tope total de la persona (`500 €`), se permite registrarlo mostrando un aviso claro de exceso sobre el tope y reflejando el excedente en `Resumen`.
- [ ] Se pueden editar y eliminar ingresos desde el `Historial` con actualización inmediata en Excel y traza en `Auditoria`.
- [ ] Validación sintáctica local con Node en verde.
