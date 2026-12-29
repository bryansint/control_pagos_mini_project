# Plan Detallado por Fases — Rediseño UX (`Presupuestos`, `Personas`, `Mi Perfil`), Corrección de Guardado y Auto-Sincronización

> **Contexto para el agente ejecutor:** Usa la skill `ejecutor-codigo`, lee `contexto.md`, `.agent/rules.md`, `docs/arquitectura.md` y `docs/funcional_tecnico.md` antes de editar. Ejecuta este plan **fase por fase** manteniendo Clean Code, Vanilla JS modular + Tailwind CDN (**sin React/JSX**) y validación con Node (`vm.Script`). **Prohibido ejecutar `clasp` o `scripts/deploy_completo.ps1`.**

---

## Diagnóstico Previo que Resuelve este Plan
1. **Pantalla sobrecargada y confusa (`Ajustes Admin`):** Mezcla parámetros del viaje, subtipologías, participantes y cambio de contraseña en un solo scroll largo, sin dejar clara la relación **Presupuesto -> Partidas/Subtipologías -> Personas -> Pagos**.
2. **Cambio de contraseña mal ubicado:** Debe salir de Configuración y vivir dentro de un botón **`Mi Perfil`** en la cabecera (junto a `Salir`), donde Carolina vea sus datos básicos y cambie su clave.
3. **Errores silenciosos y revisión de guardado en Excel:**
   - Varias llamadas `callServer(...)` en `js_historial_config.html` carecen de `.catch(...)` y de bloqueo de botón mientras guardan.
   - `registrarPago` en `PagosService.gs` llama a `calcularDistribucionAutomatica` sin `try/catch`, y `SheetsRepo.gs` no ejecuta `SpreadsheetApp.flush()` al finalizar escrituras dentro de `withScriptLock`.
   - `previsualizarDistribucion` / `registrarPago` necesitan mensajes guiados si faltan presupuestos, subtipologías o personas.
4. **Auto-sincronización al hacer `push`:** Actualmente hay que pulsar un botón en el menú del Sheets para crear/actualizar hojas; debe hacerse automáticamente al subir cambios y abrir la URL o el Sheets (`ensureSchemaReady()`).

---

## FASE 1 — Auto-sincronización del Excel, Blindaje de Escritura y Modelo `Presupuestos` (Backend Base)

### Archivos a leer/modificar
- Leer/Editar: `src/backend/Config.gs`, `src/backend/SheetsRepo.gs`, `src/backend/Main.gs`, `src/backend/AuthService.gs`

### Tareas
1. **Ampliar esquema en `src/backend/Config.gs`:**
   - Añadir `PRESUPUESTOS: 'Presupuestos'` en `APP_CONFIG.SHEETS`.
   - Añadir cabeceras de `Presupuestos`: `['ID', 'Nombre', 'Descripcion', 'TopeTotal', 'Moneda', 'Activo', 'CreadoEn']`.
   - Añadir la columna `'ID_Presupuesto'` en `APP_CONFIG.SHEET_HEADERS` para:
     - `Subtipologias`: `['ID', 'ID_Presupuesto', 'Nombre', 'TopePorPersona', 'Prioridad', 'Activa']`
     - `Personas`: `['ID', 'ID_Presupuesto', 'Nombre', 'Contacto', 'TipoTope', 'ObjetivoManual', 'FechaAlta', 'Notas']`
     - `Pagos`: añadir `'ID_Presupuesto'` después de `'ID_Persona'`.
2. **Blindar `src/backend/SheetsRepo.gs`:**
   - Al terminar `withScriptLock(fn)`, ejecutar `SpreadsheetApp.flush()` antes de liberar el lock para garantizar que toda escritura (`appendRow`, `setValue`, `deleteRow`) se refleje inmediatamente en el Google Sheets.
   - Añadir helper `isTruthyFlag(val)` (`val === true || String(val).toUpperCase() === 'TRUE' || String(val).toUpperCase() === 'VERDADERO'`) para evitar fallos con booleanos en Google Sheets en español.
   - Hacer más tolerante `AuthService.gs` usando `isTruthyFlag(encontrado.Activo)`.
3. **Auto-sincronización automática sin botón manual (`src/backend/Main.gs`):**
   - Implementar `getExpectedSchemaSignature()` usando un digest corto de `APP_CONFIG.SHEETS` + `APP_CONFIG.SHEET_HEADERS` + claves por defecto.
   - Implementar `ensureSchemaReady()` usando `PropertiesService.getScriptProperties()` (`SCHEMA_SIGNATURE`) + caché rápida en `CacheService`: si cambia la firma tras un `clasp push`, llama automáticamente a `sincronizarEstructuraSheets()`.
   - Mejorar `sincronizarEstructuraSheets()` (manteniendo alias `inicializarEstructuraSheets()`):
     - Crea hojas faltantes y cabeceras en negrita con fila 1 congelada.
     - **Migración incremental de columnas:** si una hoja ya tiene datos pero faltan columnas nuevas de `SHEET_HEADERS` (como `ID_Presupuesto`), añade las columnas faltantes al final de la fila 1 sin tocar datos existentes.
     - Crea las claves faltantes en `Configuracion`, el usuario inicial `Carolina`/`1234`, y **si no existe ningún presupuesto en `Presupuestos`**, crea automáticamente un presupuesto base (ej. `PRE_DEFAULT`, `'Viaje a Turquía'`, `TopeTotal: 500`, `Moneda: 'EUR'`, `Activo: true`) y vincula a ese `ID_Presupuesto` cualquier subtipología/persona/pago huérfano previo que no tenga `ID_Presupuesto`.
     - Registra evento en `Auditoria` (`CONFIG` / `AUTO_SYNC`) **solo si hubo cambios reales**.
   - Llamar `ensureSchemaReady()` al inicio de `doGet()`, `onOpen()` (con `try/catch`) y `loginUsuario()`.
   - Quitar `abrirSidebar()` del menú de `onOpen()` si ya no se utiliza Sidebar (dejar solo un menú limpio de utilidad/enlace si aplica, sin obligar a pulsar ningún botón para inicializar).

### Criterios de Aceptación Fase 1
- [ ] Al subir con `clasp push` y abrir la URL `/dev` o el Sheets, se crea `Presupuestos` y la columna `ID_Presupuesto` en `Subtipologias`, `Personas` y `Pagos` automáticamente sin pulsar botones.
- [ ] Todas las escrituras hacen `SpreadsheetApp.flush()` bajo `LockService`.

---

## FASE 2 — Lógica Backend: `Presupuestos` ↔ `Subtipologias` ↔ `Personas` ↔ `Pagos`

### Archivos a leer/modificar
- Leer/Editar: `src/backend/ConfigService.gs`, `src/backend/PersonasService.gs`, `src/backend/PagosService.gs`

### Tareas
1. **Gestión de Presupuestos y sus Subtipologías (`src/backend/ConfigService.gs`):**
   - `listarPresupuestos(token)` / `obtenerConfiguracion(token)`: devuelve la lista de presupuestos con sus subtipologías agrupadas y ordenadas por `Prioridad` ascendente, más la suma de subtipologías activas de cada presupuesto.
   - `guardarPresupuesto(token, presupuestoData)`: crea o actualiza un presupuesto (`ID`, `Nombre`, `Descripcion`, `TopeTotal`, `Moneda`, `Activo`) bajo `withScriptLock` + `registrarAuditoria`.
   - `eliminarPresupuesto(token, presupuestoId)`: protege integridad referencial (si tiene personas o pagos vinculados, exige desvincular/eliminar antes o desactivar).
   - Actualizar `guardarSubtipologia(token, subData)` para exigir `ID_Presupuesto` válido, calcular `Prioridad` dentro de ese presupuesto y validar duplicados por nombre dentro del mismo presupuesto.
   - Actualizar `reordenarPrioridades(token, presupuestoId, idsOrdenados)` para reordenar prioridades dentro del presupuesto indicado.
2. **Personas vinculadas a un Presupuesto (`src/backend/PersonasService.gs`):**
   - En `guardarPersona(token, personaData)`: exigir `ID_Presupuesto` válido (que exista en `Presupuestos`). Mantener `TipoTope` (`'GENERAL'` = usa `TopeTotal` del presupuesto asignado; `'MANUAL'` = usa `ObjetivoManual` propio).
   - En `listarPersonasResumen(token)`:
     - Resolver para cada persona su presupuesto (`PresupuestoNombre`, `PresupuestoTope`, `Moneda`), las subtipologías activas **de su presupuesto**, su `ObjetivoAplicado`, `TotalPagado`, `Faltante` y `DesgloseSubtipologias`.
     - Devolver también totales globales y progreso por presupuesto/subtipología.
3. **Pagos y Validación Robusta (`src/backend/PagosService.gs`):**
   - En `calcularDistribucionAutomatica(personaId, importe)`:
     - Buscar primero la persona y obtener su `ID_Presupuesto`.
     - Filtrar `Subtipologias` activas cuyo `ID_Presupuesto` coincida con el de la persona.
     - Si ese presupuesto no tiene subtipologías activas, devolver error descriptivo claro (`"El presupuesto '<nombre>' no tiene partidas/subtipologías activas configuradas."`).
   - En `registrarPago(token, pagoPayload)`:
     - Envolver todo el bloque en `try/catch` devolviendo siempre `buildResponse(false, ...)` si falla alguna validación (nunca excepciones mudas).
     - Guardar `ID_Presupuesto` en cada fila de `Pagos` junto con `ID_Persona` e `ID_Subtipologia`.
     - Verificar que el total guardado en `Pagos` > 0 y quede auditado en `Auditoria`.
   - En `listarHistorialPagos(token, filtros)`: incluir `presupuestoNombre` y permitir filtrar también opcionalmente por `presupuestoId`.

### Criterios de Aceptación Fase 2
- [ ] Cada persona queda ligada obligatoriamente a un `ID_Presupuesto`.
- [ ] El reparto automático usa exclusivamente las partidas/subtipologías del presupuesto de esa persona según su orden de prioridad.
- [ ] `registrarPago` escribe inmediatamente en la hoja `Pagos` (verificable en el Excel real al instante) y registra en `Auditoria`.

---

## FASE 3 — Rediseño UX/UI: `Mi Perfil` + `Configuración Pagos` (Pestañas `Presupuestos` y `Personas`)

### Archivos a leer/modificar
- Leer/Editar: `src/frontend/index.html`, `src/frontend/js_core.html`, `src/frontend/view_config.html`, `src/frontend/js_historial_config.html`
- Crear: `src/frontend/view_perfil.html` (o modal/vista dedicada de Perfil)

### Tareas
1. **Cabecera y Navegación (`src/frontend/index.html` y `src/frontend/js_core.html`):**
   - Renombrar la pestaña `Ajustes Admin` a **`Configuración Pagos`** (escritorio) y **`Config. Pagos`** (móvil).
   - Quitar la chapa estática `Carolina` y convertirla en un botón interactivo **`Mi Perfil`** (mostrando icono/nombre `Carolina`), accesible también en móvil.
   - Al pulsar **`Mi Perfil`**, navegar a la vista/panel `view_perfil.html` donde se muestra:
     - Información básica: Usuario (`Carolina`), Rol (`Administrador`), estado de sesión temporal (máx. 1 hora).
     - Formulario de **Cambiar Contraseña** (contraseña actual, nueva contraseña y confirmación), **eliminando** este formulario de `view_config.html`.
2. **Dividir `Configuración Pagos` (`src/frontend/view_config.html`) en 2 sub-pestañas claras:**
   - Barra superior de sub-pestañas bien visible (2 botones grandes estilo selector):
     - **Botón 1: `Presupuestos`**
     - **Botón 2: `Personas`**
   - **Sub-pestaña `Presupuestos`:**
     - Listado/selector de presupuestos existentes + botón **`+ Nuevo presupuesto`**.
     - Formulario limpio para crear/editar un presupuesto (`Nombre`, `Tope total por persona`, `Moneda`, `Descripción`, `Activo`).
     - Al seleccionar o abrir un presupuesto: panel inferior claro **"Partidas / Subtipologías de este presupuesto"** con su suma vs. tope del presupuesto, alta/edición de partidas y botones **Subir / Bajar** prioridad.
   - **Sub-pestaña `Personas`:**
     - Formulario limpio de alta/edición de participante con:
       - **Desplegable obligatorio: `Presupuesto asignado`** (muestra nombre y tope de cada presupuesto activo).
       - Nombre, Contacto, Notas.
       - **Toggle `Tope del Presupuesto` vs `Tope Manual`** (mostrando en texto claro cuál es el tope heredado del presupuesto seleccionado).
     - Lista de participantes mostrando claramente un badge con **el presupuesto al que está vinculado cada uno**, su objetivo, y botones Editar / Eliminar.
3. **Blindaje de errores y feedback en `js_historial_config.html`:**
   - Añadir `.catch(err => showToast('error', err.message || ...))` en **todas** las llamadas `callServer(...)`.
   - Deshabilitar el botón de submit (`Guardando...`) durante la petición para evitar dobles clics y mostrar mensajes claros si falta algún campo.

### Criterios de Aceptación Fase 3
- [ ] El botón `Mi Perfil` abre el perfil de Carolina con sus datos básicos y cambio de contraseña (ya no aparece dentro de Configuración Pagos).
- [ ] La pestaña se llama `Configuración Pagos` y tiene dos botones claros en sub-pestañas: `Presupuestos` y `Personas`.
- [ ] Al crear o editar una persona se elige obligatoriamente a qué presupuesto pertenece.
- [ ] Ningún botón Guardar falla en silencio: siempre muestra toast verde si guardó o toast rojo con el motivo exacto si hubo error.

---

## FASE 4 — Adaptación de `Resumen`, `Registrar Pago`, `Historial` y QA Final

### Archivos a leer/modificar
- Leer/Editar: `src/frontend/view_resumen.html`, `src/frontend/view_pagos.html`, `src/frontend/view_historial.html`, `src/frontend/js_resumen_pagos.html`, `src/frontend/js_historial_config.html`
- Documentación: `contexto.md`, `docs/funcional_tecnico.md`, `docs/arquitectura.md`

### Tareas
1. **`Registrar Pago` (`view_pagos.html` + `js_resumen_pagos.html`):**
   - Si todavía no existen presupuestos, subtipologías activas o personas registradas, mostrar un banner claro con botones directos (**"Ir a Configuración Pagos > Presupuestos"** / **"Ir a Personas"**).
   - Al elegir una persona, mostrar debajo su **Presupuesto asignado**, objetivo, pagado y faltante, y calcular automáticamente el reparto según las partidas/prioridades de **su** presupuesto.
   - Asegurar `.catch(...)` en `previsualizarDistribucion` y `registrarPago`.
2. **`Resumen` e `Historial`:**
   - En `Resumen`, mostrar el badge del presupuesto junto a cada persona (y filtro opcional por presupuesto si hay más de uno).
   - En `Historial`, mostrar la etiqueta del presupuesto en cada movimiento registrado.
3. **QA y Sincronización Documental:**
   - Ejecutar validación sintáctica con Node (`vm.Script`) sobre todos los archivos `.json`, `.gs` y `.html` de `src/`.
   - Verificar Clean Code (sin variables sin usar, sin código muerto, sin React/JSX).
   - Actualizar `contexto.md`, `docs/funcional_tecnico.md` y `docs/arquitectura.md` si cambió algún archivo o columna.

### Criterios de Aceptación Fase 4
- [ ] Flujo completo verificado: crear Presupuesto -> añadir Partidas/Subtipologías -> crear Persona vinculada a ese Presupuesto -> Registrar Pago -> ver la fila creada en la hoja `Pagos` del Excel y en `Auditoria` + `Historial`.
- [ ] Validación sintáctica local con Node en verde sin errores.
