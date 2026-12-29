# Contexto Maestro — `control_pagos_mini`

> **Propósito de este archivo:** Dar a cualquier agente de IA el contexto completo del proyecto en una sola lectura rápida para minimizar consumo de tokens. **Lee este archivo primero** antes de explorar `src/`.

## 1. Objetivo del Proyecto
Herramienta web embebida en **Google Sheets** (Google Apps Script + `HtmlService`) para controlar los pagos de un grupo de personas que organizan un **viaje a Turquía**.

Permite a la administradora (**Carolina**) definir un tope mínimo global por persona, dividir el objetivo económico en **subtipologías de gasto con prioridades configurables**, registrar personas (con tope general o tope manual individual), registrar ingresos repartidos automáticamente por prioridad, consultar el **historial de pagos** (por persona o global) y auditar cada cambio (`INSERT`, `UPDATE`, `DELETE`) con fecha y hora exacta.

## 2. Stack y Restricciones Técnicas Clave
- **Runtime Backend:** Google Apps Script V8 (`src/backend/*.gs`), alojado dentro de un Google Sheets (`SpreadsheetApp.getActiveSpreadsheet()`).
- **Frontend:** `HtmlService` con **Vanilla JS modular + Tailwind CSS (CDN)**, **100% responsivo (Mobile-First)**. **NO usar React** ni JSX (el validador `scripts/deploy_completo.ps1` compila `.gs`, `.js` y `<script>` de `.html` directamente con Node `vm.Script`).
- **Zona horaria:** `Europe/Madrid`.
- **Despliegue:** GitHub (`main`) + `clasp` (`"rootDir": "./src"`). **Prohibido** que la IA ejecute `clasp` o `scripts/deploy_completo.ps1`.

## 3. Reglas de Negocio Confirmadas
1. **Acceso y Sesión (Simple y Seguro):**
   - Pantalla de login con usuario y contraseña para proteger el acceso a la URL.
   - Usuario admin inicial: `Carolina` / contraseña inicial `1234` (guardada como hash SHA-256 + salt en hoja `Usuarios`).
   - Rol `usuario` queda solo previsto en el modelo para una posible ampliación futura (actualmente solo opera `admin`).
   - Al iniciar sesión se genera un **token temporal de máximo 1 hora**: si pasa 1 hora sin actividad/refresco, la sesión caduca automáticamente y vuelve al login.
2. **Tope Global y Tope Manual por Persona:**
   - Existe un tope mínimo global por defecto configurable en Ajustes Admin.
   - Al dar de alta o editar una persona, existe un **botón/selector** para elegir entre **Tope General** (automático) o **Tope Manual** (importe específico para esa persona).
3. **Subtipologías y Prioridades Configurables:**
   - El viaje se divide en subtipologías (ej. Transporte, Billetes/Vuelos, Alojamiento, Comida).
   - Desde el frontend (`Ajustes Admin`), el administrador ordena la **prioridad** de las subtipologías.
   - Al registrar un pago, el sistema aplica **reparto automático por prioridad** según lo que le falte por cubrir a esa persona (editable antes de confirmar si se requiere ajuste).
4. **Borrado Completo + Auditoría Inmutable:**
   - Si se elimina un pago o persona por error, se **elimina físicamente** de la hoja operativa (`Pagos` o `Personas`), pero queda registrado obligatoriamente en la hoja `Auditoria` con fecha exacta (`yyyy-MM-dd`), hora exacta (`HH:mm:ss`), actor, acción, entidad y snapshot completo.
5. **Historial en Frontend:**
   - Vista de historial filtrable por **una persona concreta** o **todas las personas**, además de subtipología, fechas y consulta del log de `Auditoria`.

## 4. Mapa de Documentación (Dónde buscar sin leer todo el código)
- Stack, reglas y contratos API (`google.script.run`): [docs/funcional_tecnico.md](docs/funcional_tecnico.md)
- Carpetas, módulos `src/` y esquema exacto de las 6 hojas de Sheets: [docs/arquitectura.md](docs/arquitectura.md)
- Planes de implementación paso a paso para agentes: [docs/tareas_agente/00_indice_planes.md](docs/tareas_agente/00_indice_planes.md)
- Scripts de entorno y deploy: [scripts/funcional_scripts.md](scripts/funcional_scripts.md)
