# Plan — Análisis Selectivo por Categoría(s) / Presupuesto(s) en Resumen y Fix de Pendiente Total

> **Contexto para el agente ejecutor:** Usa la skill `ejecutor-codigo`, lee `contexto.md`, `.agent/rules.md` y `docs/arquitectura.md`. Mantén Clean Code, Vanilla JS modular + Tailwind CDN (**sin React/JSX**), reglas de UX móvil (`text-base sm:text-sm`, modales dedicados) y valida sintaxis local con Node (`vm.Script`). **Prohibido ejecutar `clasp` o `scripts/deploy_completo.ps1`.**

---

## 1. Necesidad Funcional y Hallazgos
1. **Selección de categoría(s) / presupuesto(s) a analizar en `Resumen del Viaje`:**
   - Tanto si existe **1** presupuesto/categoría como si existen **varios** (ej. `Viaje a Turquía`, `OTRO VIAJE`), el usuario necesita poder **seleccionar qué categoría o categorías quiere analizar** (1 concreta, varias a la vez, o todas) y que **todo el resumen** (KPIs + desglose completo de participantes y sus partidas) se calcule y muestre únicamente sobre esa selección.
2. **Bug detectado en `Pendiente Total` (`src/backend/PersonasService.gs`):**
   - Actualmente `totalesGrupo.faltanteTotal` se calcula como `Math.max(0, objetivoTotalGrupo - recaudadoTotalGrupo)`.
   - Cuando una persona paga de más (ej. `p0` tiene `+72.222 €` de excedente), su excedente resta artificialmente la deuda de las demás personas (`p2`, `p3`, `P1`), mostrando `Pendiente Total: 0,00 €` cuando en realidad faltan `12.700,00 €`.
   - **Corrección:** `faltanteTotal` debe ser la suma real de `p.Faltante` de cada persona analizada (sin compensar deudas ajenas con excedentes de otra persona).

---

## 2. Archivos a Leer y Modificar
- `src/backend/PersonasService.gs`
- `src/frontend/view_resumen.html`
- `src/frontend/js_resumen_pagos.html`

---

## 3. Tareas Técnicas Detalladas

### 3.1. Backend: Fix de `faltanteTotal` Real (`src/backend/PersonasService.gs`)
- En `listarPersonasResumen(token)`:
  - Acumular `faltanteTotalGrupo += faltante` dentro del `.map` de `listaPersonas` (sumando el `Faltante` individual de cada persona, nunca restando excedentes de otras).
  - Devolver `faltanteTotal: round2_(faltanteTotalGrupo)` y `excedenteTotal: round2_(excedenteTotalGrupo)` en `totalesGrupo`.
  - Mantener `presupuestos: presupuestosLista` en la respuesta (incluyendo también presupuestos que tengan o no participantes aún, para que siempre aparezcan en el selector de categorías a analizar).

### 3.2. Frontend UI: Selector Multi-Categoría Mobile-First (`src/frontend/view_resumen.html`)
- Justo debajo de la cabecera *"Resumen del Viaje"* (y **antes** de los KPIs para dejar claro que todo lo de abajo depende de esa selección), añadir una tarjeta compacta **"Categorías / Presupuestos a analizar"**:
  - Cabecera con título breve y botón/indicador rápido (ej. `"Seleccionar todos"` / `"Limpiar"` o contador `"Mostrando X de Y categorías"`).
  - Contenedor `#resumen-categorias-chips` con botones táctiles (`flex flex-wrap gap-2`) para:
    - Chip **`Todas`** (selecciona todas las categorías/presupuestos).
    - Un chip interactivo por cada presupuesto existente (`Viaje a Turquía`, `OTRO VIAJE`, etc.), **siempre visible aunque solo haya 1 categoría**, indicando cuántos participantes tiene (ej. `Viaje a Turquía (3)`).
    - Permitir **multi-selección**: pulsar un chip alterna si está seleccionado o no (ej. analizar solo `Viaje a Turquía`, solo `OTRO VIAJE`, o ambos a la vez; si se desmarca el último, vuelve automáticamente a `Todas` o muestra aviso claro de que seleccione al menos una).
  - *(Filtro opcional secundario limpio)*: selector compacto `#resumen-filtro-partida` (`Todas las partidas` o filtrar por nombre de partida/subtipología) por si además quiere aislar cómo va una partida concreta entre los participantes seleccionados.
- Añadir un contenedor opcional `#resumen-desglose-categorias` (visible cuando haya más de 1 categoría seleccionada) con tarjetas compactas mostrando el resumen agregado por cada presupuesto seleccionado (Recaudado / Objetivo / Pendiente real / Participantes al día), seguido de los KPIs globales filtrados y el listado completo de participantes con su desglose por partidas.

### 3.3. Frontend Lógica: Recálculo Dinámico sobre la Selección (`src/frontend/js_resumen_pagos.html`)
- Guardar en estado (`AppState.resumenSelectedPresupuestos = []` -> vacío o `'ALL'` = todos; o array de `ID`s seleccionados).
- Al cargar `renderResumen(data)`:
  1. Renderizar los chips en `#resumen-categorias-chips` a partir de `data.presupuestos` (si solo hay 1, igualmente se renderiza el chip de esa categoría + `Todas` para que el flujo sea uniforme).
  2. Filtrar `personasFiltradasPorCategoria` según `AppState.resumenSelectedPresupuestos` (si es `'ALL'`, todas; si tiene IDs, solo `personas.filter(p => selectedIds.includes(p.ID_Presupuesto))`).
  3. Recalcular dinámicamente sobre `personasFiltradasPorCategoria`:
     - `recaudadoTotal` = suma de `p.TotalPagado`
     - `objetivoTotal` = suma de `p.ObjetivoAplicado`
     - `faltanteTotal` = **suma real de `p.Faltante`** (nunca compensar con excedentes)
     - `alDia` = personas con `p.Faltante <= 0`
  4. Actualizar los 4 KPIs (`#kpi-recaudado`, `#kpi-objetivo`, `#kpi-faltante`, `#kpi-participantes`) con la moneda correspondiente si todas pertenecen al mismo presupuesto (o `EUR` por defecto).
  5. Si hay más de 1 presupuesto seleccionado, renderizar el resumen compacto por cada categoría seleccionada en `#resumen-desglose-categorias`.
  6. Llamar a `renderListaPersonasResumen(personasFiltradasPorCategoria, moneda)` aplicando también el buscador por nombre (`#resumen-search-persona`) y manteniendo el desglose completo por partidas de cada persona.
- Todo el cambio de chips/categorías se recalcula instantáneamente en cliente sobre `AppState.resumenCache` (sin necesidad de bloquear con llamadas extra al Excel, ya que los datos ya se cargaron con `#processing-modal`).

### 3.4. Validación Local
- Validar sintaxis con Node (`vm.Script`) sobre todo `src/`.
- Verificar que la barra de chips sea cómoda en móvil (`360px`, chips con `py-2 px-3 min-h-[40px]` y `flex-wrap`, cero scroll horizontal).

---

## 4. Criterios de Aceptación
- [ ] En `Resumen del Viaje`, tanto si hay 1 categoría/presupuesto como si hay varias, se muestran chips seleccionables para elegir 1, varias o todas las categorías a analizar.
- [ ] Al seleccionar una o varias categorías, los 4 KPIs, el desglose por categoría y la lista de participantes con sus partidas se recalculan y filtran al instante.
- [ ] `Pendiente Total` suma los `Faltante` reales de cada persona filtrada (nunca muestra `0,00 €` si alguien aún debe dinero porque otra persona tenga excedente).
- [ ] Validación sintáctica local con Node en verde.
