# Funcional Técnico — `control_pagos_mini` (Viaje a Turquía)

> **Documento vivo:** Cualquier cambio en tecnologías, reglas de negocio o contratos de servidor debe reflejarse aquí y en `contexto.md` en la misma iteración.

---

## 1. Stack Tecnológico

| Capa | Tecnología | Justificación técnica |
|---|---|---|
| **Plataforma / Hosting** | Google Apps Script (Runtime **V8**) embebido en **Google Sheets** | Vive dentro del propio libro (`SpreadsheetApp.getActiveSpreadsheet()`), accesible desde menú (`onOpen`), sidebar o Web App (`doGet`). |
| **Base de Datos** | Google Sheets (6 hojas estructuradas) | Sin infraestructura externa; editable/observable por el admin y respaldada por `LockService` en escrituras. |
| **Backend** | JavaScript estándar GAS V8 (`.gs`) | Ámbito global compatible con Apps Script V8 y con la validación sintáctica `vm.Script` de `scripts/deploy_completo.ps1`. |
| **Frontend JS** | **Vanilla JS modular** (sin frameworks ni bundlers) | **No se usa React ni JSX**, garantizando compilación directa con `vm.Script`, carga instantánea en `HtmlService` y cero pasos de build. |
| **Estilos y UI** | **Tailwind CSS (CDN)** + CSS personalizado (`styles.html`) | Diseño **100% responsivo (Mobile-First)**, rápido de iterar y compatible con `deploy_completo.ps1` (el `<script src=...>` del CDN se omite en el validador inline). |
| **Sesión y Concurrencia** | `CacheService` (ScriptCache) + `LockService` | Tokens temporales de 1 hora en caché sin saturar el Sheets y bloqueos transaccionales en altas/ediciones/borrados. |
| **Integridad / Hash** | `Utilities.computeDigest` (SHA-256 + salt) | Protege la contraseña almacenada en la hoja `Usuarios` sin dependencias externas. |

---

## 2. Reglas de Seguridad y Sesión (Simple y Efectiva)

1. **Propósito del login:** Evitar que cualquier persona con la URL de la Web App pueda ver o modificar datos; no se implementa monitorización de actividad de usuarios ni flujos complejos.
2. **Roles:**
   - `admin`: único rol operativo en esta fase. Usuario inicial: **`Carolina`** / contraseña inicial **`1234`** (creado automáticamente al inicializar hojas con hash SHA-256 + salt).
   - `usuario`: reservado únicamente en la estructura/constantes para una posible vista futura de solo lectura.
3. **Token temporal de 1 hora (máximo):**
   - Al validar credenciales, `AuthService.gs` genera un `token` UUID almacenado en `CacheService.getScriptCache()` con TTL de **3600 segundos (1 hora)**.
   - Cada llamada autenticada válida renueva el TTL hasta **1 hora** desde la última actividad/refresco (sliding expiration de 60 minutos).
   - Si transcurre **1 hora sin refresco ni actividad**, el token expira en servidor y un temporizador de inactividad en frontend (`sessionStorage` + contador) cierra la sesión automáticamente mostrando la pantalla de login.

---

## 3. Reglas Funcionales del Negocio

### 3.1. Tope Global vs. Tope Manual por Persona
- **Tope Global:** En `Configuracion` se define el importe mínimo general por persona (ej. `500 €`).
- **Botón/Toggle en Alta y Edición de Persona:** El formulario incluye un interruptor claro **Tope General / Tope Manual**:
  - **General (por defecto):** la persona hereda dinámicamente el tope global vigente (`TipoTope = 'GENERAL'`). Si cambia el tope global, se recalcula su faltante automáticamente.
  - **Manual:** se habilita un campo numérico para fijar un tope específico (`TipoTope = 'MANUAL'`, `ObjetivoManual = X €`) para esa persona.

### 3.2. Subtipologías de Gasto y Prioridades desde Frontend
- El admin define las subtipologías del viaje (ej. `Transporte`, `Billetes/Vuelos`, `Alojamiento`, `Comida`) con:
  - `TopePorPersona`: cuánto dinero del tope corresponde a esa subtipología.
  - `Prioridad`: número entero `1, 2, 3...` editable y reordenable directamente desde la interfaz (`Ajustes Admin` con botones Subir / Bajar).
  - `Activa`: `true / false`.
- **Algoritmo de Distribución Automática por Prioridad (al registrar un pago):**
  1. Se obtienen las subtipologías activas ordenadas ascendentemente por `Prioridad` (`1` primero).
  2. Se calcula cuánto ha pagado ya esa persona en cada subtipología (`pagadoSub`) y cuánto le falta para su `TopePorPersona` (ajustado proporcionalmente si la persona tiene tope manual distinto del global, o respecto al tope configurado de la subtipología).
  3. El importe del nuevo ingreso se va asignando secuencialmente a cada subtipología con saldo pendiente hasta agotar el importe ingresado.
  4. Si sobra importe tras cubrir todas las subtipologías activas, se asigna a la última subtipología prioritaria o a un concepto de excedente/bolsa según confirmación visual en el formulario (donde el admin ve la vista previa del reparto antes de guardar y puede ajustarlo manualmente si lo necesita).

### 3.3. Borrado Físico Completo + Auditoría Inmutable
- Cuando se elimina un pago (o movimiento) o una persona por equivocación:
  - El registro se **elimina físicamente** de su hoja (`Pagos` o `Personas`) para mantener las tablas limpias.
  - Inmediatamente antes/después del borrado, `AuditService.gs` inserta una fila inmutable en `Auditoria` con **fecha exacta (`yyyy-MM-dd`)**, **hora exacta (`HH:mm:ss`)**, actor (`Carolina`), acción (`DELETE`), entidad, ID y un JSON/resumen completo de los datos eliminados.
- Igualmente quedan auditados todos los `INSERT`, `UPDATE`, cambios en `CONFIG` y `LOGIN`.

### 3.4. Historial y Consultas
- **Resumen:** KPIs globales del viaje, barra de progreso por cada subtipología y listado responsivo de personas con: *Tope aplicado (General/Manual)*, *Total ingresado*, *Faltante*, *% progreso* y desglose por subtipología.
- **Historial:** Tabla/tarjetas filtrables por **una persona concreta** o **todas las personas**, por subtipología y rango de fechas, con totales dinámicos y acción de editar/eliminar.
- **Auditoría:** Sub-vista de solo lectura para consultar los eventos registrados en la hoja `Auditoria` con fecha y hora exacta.

---

## 4. Contrato Estándar Backend ↔ Frontend (`google.script.run`)

Todas las funciones públicas expuestas al frontend devuelven un objeto uniforme:

```javascript
{
  ok: true | false,
  code: 'OK' | 'UNAUTHORIZED' | 'VALIDATION_ERROR' | 'NOT_FOUND' | 'INTERNAL_ERROR',
  message: 'Mensaje legible en español para feedback UI',
  data: {} | [] | null
}
```

### Endpoints públicos previstos
- **Auth:** `loginUsuario(username, password)`, `cerrarSesion(token)`, `refrescarSesion(token)`, `cambiarPassword(token, actual, nueva)`.
- **Config y Subtipologías:** `obtenerConfiguracion(token)`, `guardarConfiguracionGlobal(token, payload)`, `guardarSubtipologia(token, subData)`, `reordenarPrioridades(token, idsOrdenados)`, `eliminarSubtipologia(token, id)`.
- **Personas:** `listarPersonasResumen(token)`, `guardarPersona(token, personaData)`, `eliminarPersona(token, id)`.
- **Pagos e Historial:** `previsualizarDistribucion(token, personaId, importe)`, `registrarPago(token, pagoPayload)`, `actualizarPago(token, movimientoId, pagoPayload)`, `eliminarMovimientoPago(token, movimientoId)`, `listarHistorialPagos(token, filtros)`.
- **Auditoría:** `listarAuditoria(token, filtros)`.
