# Funcional Técnico — `control_pagos_mini` (Viaje a Turquía)

> **Documento vivo:** Cualquier cambio en tecnologías, reglas de negocio o contratos de servidor debe reflejarse aquí y en `contexto.md` en la misma iteración.

---

## 1. Stack Tecnológico

| Capa | Tecnología | Justificación técnica |
|---|---|---|
| **Plataforma / Hosting** | Google Apps Script (Runtime **V8**) embebido en **Google Sheets** | Vive dentro del propio libro (`SpreadsheetApp.getActiveSpreadsheet()`), accesible desde menú (`onOpen`), sidebar o Web App (`doGet`). |
| **Base de Datos** | Google Sheets (7 hojas estructuradas) | Sin infraestructura externa; editable/observable por el admin y respaldada por `LockService` + `SpreadsheetApp.flush()` en escrituras. |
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

### 3.1. Presupuestos, Subtipologías y Personas Vinculadas
- **Configuración Pagos (2 sub-pestañas claras: `Presupuestos` y `Personas`):**
  - **Presupuestos:** permite crear uno o varios presupuestos (`Nombre`, `TopeTotal`, `Moneda`, `Activo`) y configurar dentro de cada presupuesto sus **subtipologías/partidas** (`TopePorPersona`, `Prioridad` reordenable con Subir/Bajar).
  - **Personas:** cada participante se vincula obligatoriamente a un **Presupuesto** (`ID_Presupuesto`) y dispone de un interruptor **Tope del Presupuesto (General) / Tope Manual** para fijar un tope individual si fuera necesario.
- **Mi Perfil (botón en cabecera):** muestra la información básica del usuario autenticado (`Carolina`, rol `admin`, estado de sesión) y el formulario de cambio de contraseña (separado de `Configuración Pagos`).

### 3.2. Algoritmo de Distribución Automática por Prioridad
- Al registrar un pago para una persona:
  1. Se toman las subtipologías activas pertenecientes al **`ID_Presupuesto`** de esa persona, ordenadas por `Prioridad` (`1` primero).
  2. Se calcula cuánto ha pagado ya esa persona en cada subtipología (`pagadoSub`) y cuánto le falta para cubrir su `TopePorPersona`.
  3. El importe del nuevo ingreso se asigna secuencialmente a cada subtipología pendiente hasta agotar el importe ingresado (editable en vista previa antes de confirmar).
  4. Si sobra importe tras cubrir todas las partidas activas (o si el presupuesto aún no tiene partidas configuradas, o el pago supera el tope de la persona), se muestra un aviso claro de **excedente** y todo el sobrante se asigna a la partida especial **`Excedente`** (creándola automáticamente en ese presupuesto si no existe), permitiendo además editar el desglose manualmente antes de guardar o editar el movimiento posteriormente desde `Historial`.

### 3.3. Borrado Físico Completo + Auditoría Inmutable
- Cuando se elimina un pago (o movimiento) o una persona por equivocación:
  - El registro se **elimina físicamente** de su hoja (`Pagos` o `Personas`) para mantener las tablas limpias.
  - Inmediatamente antes/después del borrado, `AuditService.gs` inserta una fila inmutable en `Auditoria` con **fecha exacta (`yyyy-MM-dd`)**, **hora exacta (`HH:mm:ss`)**, actor (`Carolina`), acción (`DELETE`), entidad, ID y un JSON/resumen completo de los datos eliminados.
- Igualmente quedan auditados todos los `INSERT`, `UPDATE`, cambios en `CONFIG` y `LOGIN`.

### 3.4. Historial y Consultas
- **Resumen:** KPIs globales del viaje y listado responsivo de todas las personas con: *Presupuesto*, *Tope aplicado (General/Manual)*, *Total ingresado*, *Faltante*, *% progreso* y desglose individual de cómo se ha dividido su presupuesto por partidas/subtipologías (sin progreso grupal de subtipologías).
- **Historial:** Tabla/tarjetas filtrables por **una persona concreta** o **todas las personas**, por subtipología y rango de fechas, con totales dinámicos y acción de eliminar.
- **Auditoría:** Sub-vista de solo lectura para consultar los eventos registrados en la hoja `Auditoria` con fecha y hora exacta (serializados como `string` desde backend para compatibilidad con `google.script.run`).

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
- **Presupuestos y Subtipologías:** `obtenerConfiguracion(token)`, `listarPresupuestos(token)`, `guardarPresupuesto(token, presupuestoData)`, `eliminarPresupuesto(token, id)`, `guardarConfiguracionGlobal(token, payload)`, `guardarSubtipologia(token, subData)`, `reordenarPrioridades(token, presupuestoId, idsOrdenados)`, `eliminarSubtipologia(token, id)`.
- **Personas:** `listarPersonasResumen(token)`, `guardarPersona(token, personaData)`, `eliminarPersona(token, id, forzarConPagos)`.
- **Pagos e Historial:** `previsualizarDistribucion(token, personaId, importe)`, `registrarPago(token, pagoPayload)`, `actualizarPago(token, movimientoId, pagoPayload)`, `eliminarMovimientoPago(token, movimientoId)`, `listarHistorialPagos(token, filtros)`.
- **Auditoría:** `listarAuditoria(token, filtros)`.
