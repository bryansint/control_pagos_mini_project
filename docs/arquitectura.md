# Arquitectura del Proyecto — `control_pagos_mini`

> **Propósito:** Definir la estructura exacta de carpetas, módulos y hojas de Google Sheets para que cualquier agente navegue directo al archivo necesario sin explorar ni leer archivos innecesarios. **Actualizar este documento si se añaden o renombran módulos.**

---

## 1. Estructura de Carpetas del Repositorio

```text
control_pagos_mini/
├── contexto.md                        # Contexto maestro compacto (leer PRIMERO)
├── .clasp.json                        # Vinculación Apps Script ("rootDir": "./src")
├── .claspignore                       # Solo sube src/ a Apps Script
├── .gitignore                         # Excluye .env, node_modules, temporales
├── .env.example                       # Plantilla opcional local
├── .agent/
│   ├── rules.md                       # Reglas: idioma, separación de roles, Clean Code, prohibición clasp y tokens
│   └── skills/
│       ├── arquitecto-planificador/   # Skill para este chat (pensar, revisar, documentar .md y planificar)
│       │   └── SKILL.md
│       └── ejecutor-codigo/           # Skill para otros chats (ejecutar planes de tareas_agente/)
│           └── SKILL.md
├── docs/
│   ├── Buenas practicas.md            # Comandos rápidos clasp + GitHub
│   ├── funcional_tecnico.md           # Stack, reglas de negocio y contratos API
│   ├── arquitectura.md                # Este documento (estructura, módulos y esquema Sheets)
│   └── tareas_agente/                 # Planes de trabajo activos para agentes IA
│       ├── tarea_agente.md            # Plan activo (análisis por categorías en Resumen y fix Pendiente Total)
│       └── tarea_agente_2.md          # Plan UX: carga global con modal, validación previa y modales dedicados
├── scripts/
│   ├── deploy_completo.ps1            # Validación Node + GitHub push + clasp push/deploy
│   ├── preparar_instalacion_local.ps1 # Setup inicial de equipo/repo
│   └── funcional_scripts.md           # Documentación de scripts/
└── src/                               # ÚNICA carpeta que sube a Google Apps Script
    ├── appsscript.json                # Manifiesto GAS V8 (Europe/Madrid, Web App)
    ├── backend/                       # Lógica servidor (.gs)
    │   ├── Config.gs                  # Constantes, cabeceras de 7 hojas, roles y acceso Spreadsheet
    │   ├── Main.gs                    # onOpen(), doGet(), include(), ensureSchemaReady() y auto-sync
    │   ├── SheetsRepo.gs              # Lectura/escritura dinámica, LockService, flush() y serializeSheetDate()
    │   ├── AuditService.gs            # Registro inmutable y consulta serializada de hoja Auditoria
    │   ├── AuthService.gs             # Login, SHA-256+salt, token temporal 1h en CacheService
    │   ├── ConfigService.gs           # CRUD Presupuestos, Subtipologias y reordenamiento de prioridades
    │   ├── PersonasService.gs         # CRUD Personas (vinculadas a Presupuesto, General/Manual) y saldos
    │   └── PagosService.gs            # Reparto por prioridad, control de topes, Excedente, edición e historial
    └── frontend/                      # Interfaz HtmlService (Vanilla JS modular + Tailwind CDN)
        ├── index.html                 # Shell HTML5, Tailwind CDN, barra móvil con iconos, modales globales
        ├── styles.html                # CSS mobile-first (inputs 16px <640px, safe-bottom, spinner)
        ├── view_login.html            # Parcial HTML: pantalla de acceso
        ├── view_perfil.html           # Parcial HTML: Mi Perfil (datos de usuario y cambio de clave)
        ├── view_resumen.html          # Parcial HTML: selector de categorías, KPIs y detalle por persona
        ├── view_pagos.html            # Parcial HTML: registrar pago + vista previa con control de topes
        ├── view_historial.html        # Parcial HTML: historial filtrable, Auditoría y #edit-pago-modal
        ├── view_config.html           # Parcial HTML: Configuración Pagos + modales #edit-presupuesto/subtipologia/persona
        ├── js_core.html               # Parcial JS (<script>): AppState, callServer, sesión 1h, closeAllModals, router
        ├── js_resumen_pagos.html      # Parcial JS (<script>): lógica UI de Resumen y Registrar Pago
        └── js_historial_config.html   # Parcial JS (<script>): lógica UI de Historial, Auditoría, Config. Pagos y Perfil
```

---

## 2. Decisiones Clave de Diseño (Por qué está organizado así)

1. **Sin React / Sin JSX:** El validador automático de `scripts/deploy_completo.ps1` compila cada bloque `<script>` inline con `new vm.Script()`. Usar **Vanilla JS modular** dividido por responsabilidad (`js_core.html`, `js_resumen_pagos.html`, `js_historial_config.html`) evita transpiladores y garantiza compatibilidad total con `clasp push`.
2. **Parciales HTML separados por vista (`view_*.html`):** Cada pestaña vive en su propio parcial insertado con `<?!= include('frontend/view_...'); ?>`, reduciendo el consumo de tokens al editar una vista concreta.
3. **Tailwind CSS vía CDN (`<script src="https://cdn.tailwindcss.com"></script>`):** Diseño **Mobile-First** sin `node_modules` ni compilación CSS (`min-h-[100dvh]`, `pb-24` con `safe-bottom`, inputs de `16px` en móvil `<640px`, modales con scroll `max-h-[92dvh]`).
4. **Reglas de Modales y Portales (Cero Solapamientos):**
   - **Validar primero, cargar después:** toda validación y confirmación (`#confirm-modal`, `z-50`) ocurre antes de abrir `#processing-modal` (`z-[60]`) o tras cerrarlo; `#toast-container` va en `z-[70]`.
   - **Toda edición en modal dedicado (`z-40`):** Presupuestos (`#edit-presupuesto-modal`), Partidas (`#edit-subtipologia-modal`), Personas (`#edit-persona-modal`) y Pagos (`#edit-pago-modal`) nunca editan inline en los formularios de alta.
5. **Capa `SheetsRepo.gs` compartida:** Centraliza lectura por cabeceras dinámicas, `LockService` (`waitLock(10000)` + `SpreadsheetApp.flush()`), serialización de `Date` a `string` (`serializeSheetDate()`) para `google.script.run` y borrado físico con snapshot.

---

## 3. Esquema de Base de Datos en Google Sheets

### 3.1. Hoja `Configuracion`
| Columna | Tipo | Descripción |
|---|---|---|
| `Clave` | String | Identificador único (`OBJETIVO_MINIMO_GLOBAL`, `MONEDA`, `NOMBRE_VIAJE`). |
| `Valor` | String/Number | Valor actual (ej. `500`, `EUR`, `Viaje a Turquía`). |
| `Descripcion` | String | Texto explicativo para el administrador. |
| `ActualizadoEn` | String | Fecha y hora (`yyyy-MM-dd HH:mm:ss`). |

### 3.2. Hoja `Usuarios`
| Columna | Tipo | Descripción |
|---|---|---|
| `Usuario` | String | Nombre de usuario único (inicial: `Carolina`). |
| `PasswordHash` | String | Hash SHA-256 en hexadecimal (`hash(salt + password)`). |
| `Salt` | String | Cadena aleatoria única por usuario. |
| `Rol` | String | `admin` (activo) o `usuario` (reservado futuro). |
| `Activo` | Boolean | `TRUE` / `FALSE`. |
| `CreadoEn` | String | Fecha y hora de creación. |

### 3.3. Hoja `Presupuestos`
| Columna | Tipo | Descripción |
|---|---|---|
| `ID` | String | Identificador único (`PRE_xxx`). |
| `Nombre` | String | Nombre del presupuesto (ej. `Viaje a Turquía`). |
| `Descripcion` | String | Descripción breve opcional. |
| `TopeTotal` | Number | Tope mínimo objetivo por persona en este presupuesto. |
| `Moneda` | String | Ej. `EUR`. |
| `Activo` | Boolean | `TRUE` / `FALSE`. |
| `CreadoEn` | String | Fecha y hora de creación (`yyyy-MM-dd HH:mm:ss`). |

### 3.4. Hoja `Subtipologias`
| Columna | Tipo | Descripción |
|---|---|---|
| `ID` | String | UUID corto o identificador (`SUB_xxx`). |
| `ID_Presupuesto` | String | Referencia a `Presupuestos.ID`. |
| `Nombre` | String | Ej. `Transporte`, `Billetes`, `Comida`, `Alojamiento`. |
| `TopePorPersona` | Number | Importe objetivo de esta subtipología por persona. |
| `Prioridad` | Number | Orden de reparto automático (`1`, `2, 3`...) dentro del presupuesto. |
| `Activa` | Boolean | `TRUE` / `FALSE`. |

### 3.5. Hoja `Personas`
| Columna | Tipo | Descripción |
|---|---|---|
| `ID` | String | Identificador único (`PER_xxx`). |
| `ID_Presupuesto` | String | Presupuesto asignado (`Presupuestos.ID`). |
| `Nombre` | String | Nombre completo o alias del viajero. |
| `Contacto` | String | Teléfono/email opcional. |
| `TipoTope` | String | `GENERAL` (usa `TopeTotal` de su presupuesto) o `MANUAL` (usa `ObjetivoManual`). |
| `ObjetivoManual` | Number | Importe específico si `TipoTope === 'MANUAL'` (`0` si `GENERAL`). |
| `FechaAlta` | String | Fecha de registro (`yyyy-MM-dd HH:mm:ss`). |
| `Notas` | String | Observaciones opcionales. |

### 3.6. Hoja `Pagos`
| Columna | Tipo | Descripción |
|---|---|---|
| `ID_Pago` | String | ID único de la línea de desglose (`PAG_xxx`). |
| `ID_Movimiento` | String | ID común que agrupa los repartos de un mismo ingreso (`MOV_xxx`). |
| `FechaHoraRegistro` | String | Timestamp exacto del sistema (`yyyy-MM-dd HH:mm:ss`). |
| `FechaPago` | String | Fecha real en la que la persona entregó el dinero (`yyyy-MM-dd`). |
| `ID_Persona` | String | Referencia a `Personas.ID`. |
| `ID_Presupuesto` | String | Referencia a `Presupuestos.ID`. |
| `ID_Subtipologia` | String | Referencia a `Subtipologias.ID`. |
| `Importe` | Number | Cantidad asignada a esa subtipología en euros. |
| `MetodoPago` | String | Ej. `Efectivo`, `Bizum`, `Transferencia`. |
| `Concepto` | String | Nota opcional del pago. |
| `RegistradoPor` | String | Usuario admin que registró el movimiento. |

### 3.7. Hoja `Auditoria`
| Columna | Tipo | Descripción |
|---|---|---|
| `ID_Evento` | String | UUID del evento de auditoría. |
| `Fecha` | String | Fecha exacta (`yyyy-MM-dd`). |
| `Hora` | String | Hora exacta (`HH:mm:ss`). |
| `Actor` | String | Usuario que ejecutó la acción (`Carolina`, `sistema`). |
| `Accion` | String | `INSERT`, `UPDATE`, `DELETE`, `CONFIG`, `LOGIN`. |
| `Entidad` | String | `Persona`, `Pago`, `Subtipologia`, `Configuracion`, `Usuario`. |
| `ID_Entidad` | String | ID afectado (`PER_xxx`, `MOV_xxx`, etc.). |
| `Detalle` | String | Snapshot/resumen JSON antes y después de la operación. |

---

## 4. Mapa Rápido de Navegación para IA (Ahorro de Tokens)

| Si necesitas trabajar en... | Lee únicamente... |
|---|---|
| Acceso, token 1h, Mi Perfil y contraseñas | `src/backend/AuthService.gs`, `src/frontend/view_login.html`, `src/frontend/view_perfil.html`, `src/frontend/js_core.html` |
| Lectura/escritura, locks, `Date` y auto-sync | `src/backend/Config.gs`, `src/backend/SheetsRepo.gs`, `src/backend/Main.gs` |
| Presupuestos, partidas y prioridades | `src/backend/ConfigService.gs`, `src/frontend/view_config.html`, `src/frontend/js_historial_config.html` |
| Alta/edición de personas y Resumen | `src/backend/PersonasService.gs`, `src/frontend/view_resumen.html`, `src/frontend/view_config.html`, `src/frontend/js_resumen_pagos.html` |
| Registro/reparto/topes/Excedente/edición de pagos | `src/backend/PagosService.gs`, `src/frontend/view_pagos.html`, `src/frontend/js_resumen_pagos.html` |
| Historial de pagos (`#edit-pago-modal`) y Auditoría | `src/backend/AuditService.gs`, `src/backend/PagosService.gs`, `src/frontend/view_historial.html`, `src/frontend/js_historial_config.html` |
