# Contexto Maestro — `control_pagos_mini`

> **Propósito de este archivo:** Dar a cualquier agente de IA el contexto completo del proyecto en una sola lectura rápida para minimizar consumo de tokens. **Lee este archivo primero** antes de explorar `src/`.

## 1. Objetivo del Proyecto
Herramienta web embebida en **Google Sheets** (Google Apps Script + `HtmlService`) para controlar los pagos de un grupo de personas que organizan viajes (inicialmente **Viaje a Turquía** y otros presupuestos configurables).

Permite a la administradora (**Carolina**) gestionar uno o varios **Presupuestos** con sus **subtipologías/partidas y prioridades configurables**, vincular a cada **Persona** a un presupuesto concreto (con tope del presupuesto o tope manual individual), registrar ingresos repartidos automáticamente por prioridad (aislando sobrantes en `Excedente`), analizar el **Resumen** por categoría(s)/presupuesto(s), consultar y editar el **historial de pagos** y auditar cada cambio (`INSERT`, `UPDATE`, `DELETE`) con fecha y hora exacta.

## 2. Stack y Restricciones Técnicas Clave
- **Runtime Backend:** Google Apps Script V8 (`src/backend/*.gs`), alojado dentro de un Google Sheets (`SpreadsheetApp.getActiveSpreadsheet()`). Interfaz principal vía Web App (`doGet` en `/dev` y `/exec`).
- **Frontend:** `HtmlService` con **Vanilla JS modular + Tailwind CSS (CDN)**, **100% responsivo Mobile-First** (`100dvh`, inputs `16px` en `<640px` contra zoom iOS, barra inferior móvil con iconos). **NO usar React** ni JSX (el validador `scripts/deploy_completo.ps1` compila `.gs`, `.js` y `<script>` de `.html` directamente con Node `vm.Script`).
- **Reglas UX obligatorias:**
  1. **Validar primero, cargar después:** toda validación y confirmación (`#confirm-modal`) se resuelve antes de abrir `#processing-modal`.
  2. **Modal de carga hasta pintado real:** `#processing-modal` cubre toda carga inicial, refresco, filtro y escritura hasta que los datos lleguen y se pinten en el DOM (`return` en todas las promesas + `requestAnimationFrame`).
  3. **Toda edición en modal dedicado:** Presupuestos, Partidas, Personas y Pagos se editan exclusivamente en su modal (`#edit-*-modal`), nunca inline en formularios de alta.
- **Zona horaria:** `Europe/Madrid`.
- **Despliegue:** GitHub (`main`) + `clasp` (`"rootDir": "./src"`). **Prohibido** que la IA ejecute `clasp` o `scripts/deploy_completo.ps1`.

## 3. Reglas de Negocio Confirmadas
1. **Acceso, Sesión y Mi Perfil:**
   - Pantalla de login con usuario y contraseña para proteger el acceso a la URL.
   - Usuario admin inicial: `Carolina` / contraseña inicial `1234` (guardada como hash SHA-256 + salt en hoja `Usuarios`).
   - Botón **`Mi Perfil`** en cabecera (información básica del usuario y cambio de contraseña).
   - Rol `usuario` queda solo previsto en el modelo para una posible ampliación futura (actualmente solo opera `admin`).
   - Al iniciar sesión se genera un **token temporal de máximo 1 hora**: si pasa 1 hora sin actividad/refresco, la sesión caduca automáticamente y vuelve al login.
2. **Presupuestos, Subtipologías y Personas Vinculadas:**
   - Desde **`Configuración Pagos`** (sub-pestañas **`Presupuestos`** y **`Personas`**):
     - En **`Presupuestos`**: se crean uno o varios presupuestos (nombre, tope total por persona, moneda) y sus **subtipologías/partidas** con importe objetivo y **prioridad** ordenable.
     - En **`Personas`**: cada persona se vincula obligatoriamente a un **Presupuesto** (`ID_Presupuesto`), con botón/selector para usar el **Tope del Presupuesto (General)** o un **Tope Manual** específico.
   - **Pagos, Topes y `Excedente`:** al registrar o editar un pago, ninguna partida normal puede superar su pendiente/tope (`TopePorPersona - yaPagado`); cualquier exceso o ingreso sin partidas configuradas se aísla en la partida automática **`Excedente`** (y en UI se pregunta al usuario si quiere enviar excesos a `Excedente` o ajustar el total).
3. **Auto-sincronización de Esquema del Excel:**
   - `ensureSchemaReady()` + `sincronizarEstructuraSheets()` sincronizan automáticamente nuevas hojas, columnas y datos base tras hacer `clasp push` (`doGet`, `onOpen`, `loginUsuario`) sin botones obligatorios, usando `SpreadsheetApp.flush()` bajo `LockService` y serializando fechas a `string` para `google.script.run`.
4. **Borrado Completo + Auditoría Inmutable:**
   - Si se elimina un pago, persona, partida o presupuesto por error, se **elimina físicamente** de su hoja y queda registrado obligatoriamente en `Auditoria` con fecha exacta (`yyyy-MM-dd`), hora exacta (`HH:mm:ss`), actor, acción, entidad y snapshot completo.
5. **Resumen Selectivo, Historial y Auditoría:**
   - **`Resumen`**: selector multi-categoría/presupuesto (chips) que recalcula KPIs (`Pendiente Total` = suma real de `Faltante` individual), desglose por categoría y detalle por partidas de cada persona.
   - **`Historial`**: filtrable por persona (una o todas), subtipología y fechas, con edición en `#edit-pago-modal` (recuperando la distribución exacta) y consulta del log de `Auditoria`.

## 4. Mapa de Documentación (Dónde buscar sin leer todo el código)
- Stack, reglas y contratos API reales (`google.script.run`): [docs/funcional_tecnico.md](docs/funcional_tecnico.md)
- Carpetas, módulos `src/` y esquema exacto de las 7 hojas de Sheets: [docs/arquitectura.md](docs/arquitectura.md)
- Planes en `docs/tareas_agente/`: [tarea_agente.md](docs/tareas_agente/tarea_agente.md) y [tarea_agente_2.md](docs/tareas_agente/tarea_agente_2.md)
- Scripts de entorno y deploy: [scripts/funcional_scripts.md](scripts/funcional_scripts.md)
