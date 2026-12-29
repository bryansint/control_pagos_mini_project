# Contexto Maestro — `control_pagos_mini`

> **Propósito de este archivo:** Dar a cualquier agente de IA el contexto completo del proyecto en una sola lectura rápida para minimizar consumo de tokens. **Lee este archivo primero** antes de explorar `src/`.

## 1. Objetivo del Proyecto
Herramienta web embebida en **Google Sheets** (Google Apps Script + `HtmlService`) para controlar los pagos de un grupo de personas que organizan un **viaje a Turquía**.

Permite a la administradora (**Carolina**) gestionar uno o varios **Presupuestos** con sus **subtipologías/partidas y prioridades configurables**, vincular a cada **Persona** a un presupuesto concreto (con tope del presupuesto o tope manual individual), registrar ingresos repartidos automáticamente por prioridad, consultar el **historial de pagos** (por persona o global) y auditar cada cambio (`INSERT`, `UPDATE`, `DELETE`) con fecha y hora exacta.

## 2. Stack y Restricciones Técnicas Clave
- **Runtime Backend:** Google Apps Script V8 (`src/backend/*.gs`), alojado dentro de un Google Sheets (`SpreadsheetApp.getActiveSpreadsheet()`).
- **Frontend:** `HtmlService` con **Vanilla JS modular + Tailwind CSS (CDN)**, **100% responsivo (Mobile-First)**. **NO usar React** ni JSX (el validador `scripts/deploy_completo.ps1` compila `.gs`, `.js` y `<script>` de `.html` directamente con Node `vm.Script`).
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
   - Desde **`Configuración Pagos`** (dividida en dos sub-pestañas claras: **`Presupuestos`** y **`Personas`**):
     - En **`Presupuestos`**: se crean uno o varios presupuestos (nombre, tope total por persona, moneda) y sus **subtipologías/partidas** con importe objetivo y **prioridad** ordenable.
     - En **`Personas`**: cada persona se vincula obligatoriamente a un **Presupuesto** (`ID_Presupuesto`), con botón/selector para usar el **Tope del Presupuesto (General)** o un **Tope Manual** específico.
   - Al registrar un pago, el sistema toma las partidas y prioridades del presupuesto de esa persona y aplica **reparto automático por prioridad** (editable antes de confirmar).
3. **Auto-sincronización de Esquema del Excel:**
   - `ensureSchemaReady()` + `sincronizarEstructuraSheets()` sincronizan automáticamente nuevas hojas, columnas y datos base tras hacer `clasp push` (al abrir URL `/dev`, `/exec`, `onOpen` o login) sin pulsar botones manuales, usando `SpreadsheetApp.flush()` bajo `LockService`.
4. **Borrado Completo + Auditoría Inmutable:**
   - Si se elimina un pago o persona por error, se **elimina físicamente** de la hoja operativa (`Pagos` o `Personas`), pero queda registrado obligatoriamente en la hoja `Auditoria` con fecha exacta (`yyyy-MM-dd`), hora exacta (`HH:mm:ss`), actor, acción, entidad y snapshot completo.
5. **Historial en Frontend:**
   - Vista de historial filtrable por **una persona concreta** o **todas las personas**, además de presupuesto/subtipología, fechas y consulta del log de `Auditoria`.

## 4. Mapa de Documentación (Dónde buscar sin leer todo el código)
- Stack, reglas y contratos API (`google.script.run`): [docs/funcional_tecnico.md](docs/funcional_tecnico.md)
- Carpetas, módulos `src/` y esquema exacto de las 7 hojas de Sheets: [docs/arquitectura.md](docs/arquitectura.md)
- Plan detallado por fases para agentes: [docs/tareas_agente/tarea_agente.md](docs/tareas_agente/tarea_agente.md)
- Scripts de entorno y deploy: [scripts/funcional_scripts.md](scripts/funcional_scripts.md)
