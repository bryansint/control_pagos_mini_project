# Funcional Técnico — `control_pagos_mini` (Viaje a Turquía)

> **Documento vivo:** Cualquier cambio en tecnologías, reglas de negocio o contratos de servidor debe reflejarse aquí y en `contexto.md` en la misma iteración.

---

## 1. Stack Tecnológico

| Capa | Tecnología | Justificación técnica |
|---|---|---|
| **Plataforma / Hosting** | Google Apps Script (Runtime **V8**) embebido en **Google Sheets** | Vive dentro del propio libro (`SpreadsheetApp.getActiveSpreadsheet()`), interfaz principal en Web App (`doGet`) y auto-sincronización `ensureSchemaReady()` en `onOpen`, `doGet` y `loginUsuario`. |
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

### 3.1. Presupuestos, Subtipologías, Personas y Edición en Modales
- **Configuración Pagos (2 sub-pestañas claras: `Presupuestos` y `Personas`):**
  - **Presupuestos:** permite crear uno o varios presupuestos (`Nombre`, `TopeTotal`, `Moneda`, `Activo`) y configurar dentro de cada presupuesto sus **subtipologías/partidas** (`TopePorPersona`, `Prioridad` reordenable con Subir/Bajar).
  - **Personas:** cada participante se vincula obligatoriamente a un **Presupuesto** (`ID_Presupuesto`) y dispone de un interruptor **Tope del Presupuesto (General) / Tope Manual** para fijar un tope individual si fuera necesario.
- **Mi Perfil (botón en cabecera):** muestra la información básica del usuario autenticado (`Carolina`, rol `admin`, estado de sesión) y el formulario de cambio de contraseña (separado de `Configuración Pagos`).
- **Regla UX de Edición y Carga:** toda edición (**Presupuesto**, **Partida**, **Persona**, **Pago**) se abre en un modal dedicado (`#edit-*-modal`), validando siempre antes de abrir el modal bloqueante de carga (`#processing-modal`).

### 3.2. Algoritmo de Distribución Automática, Control de Topes y `Excedente`
- Al registrar o editar un pago para una persona:
  1. Se toman las subtipologías activas pertenecientes al **`ID_Presupuesto`** de esa persona, ordenadas por `Prioridad` (`1` primero), dejando aparte la partida automática `Excedente`.
  2. Se calcula cuánto ha pagado ya esa persona en cada subtipología (`pagadoSub`) y cuánto le falta para cubrir su `TopePorPersona` (`pendienteAntes`).
  3. El importe del nuevo ingreso se asigna secuencialmente a cada subtipología pendiente hasta agotar el importe ingresado (editable en vista previa antes de confirmar).
  4. **Protección estricta de topes:** ninguna partida normal (`!esExcedente`) puede recibir más de su `pendienteAntes`; si el usuario introduce un importe superior, la interfaz avisa y pregunta si desea enviar el exceso a `Excedente` o ajustar el importe total, y el backend valida igualmente que no se exceda el tope de ninguna partida normal.
  5. Si sobra importe tras cubrir todas las partidas activas (o si el presupuesto aún no tiene partidas configuradas, o el pago supera el tope de la persona), se muestra un aviso claro de **excedente** y todo el sobrante se asigna a la partida especial **`Excedente`** (creándola automáticamente en ese presupuesto si no existe con `TopePorPersona = 0` y `Prioridad = 999`).

### 3.3. Borrado Físico Completo + Auditoría Inmutable
- Cuando se elimina un pago (o movimiento) o una persona por equivocación:
  - El registro se **elimina físicamente** de su hoja (`Pagos` o `Personas`) para mantener las tablas limpias.
  - Inmediatamente antes/después del borrado, `AuditService.gs` inserta una fila inmutable en `Auditoria` con **fecha exacta (`yyyy-MM-dd`)**, **hora exacta (`HH:mm:ss`)**, actor (`Carolina`), acción (`DELETE`), entidad, ID y un JSON/resumen completo de los datos eliminados.
- Igualmente quedan auditados todos los `INSERT`, `UPDATE`, cambios en `CONFIG` y `LOGIN`.

### 3.4. Resumen, Historial y Auditoría
- **Resumen:** selector multi-categoría/presupuesto (chips seleccionables aunque solo exista 1 categoría) que recalcula KPIs (`Pendiente Total` = suma real de `Faltante` individual), desglose comparativo por categoría y listado responsivo de personas con su progreso y desglose individual por partidas.
- **Historial:** tabla/tarjetas filtrables por **una persona concreta** o **todas las personas**, por subtipología y rango de fechas, con totales dinámicos, edición mediante `#edit-pago-modal` (recuperando la distribución guardada con `obtenerMovimientoPago`) y eliminación física auditada.
- **Auditoría:** sub-vista de solo lectura para consultar los eventos registrados en la hoja `Auditoria` con fecha y hora exacta (serializados como `string` desde backend para compatibilidad con `google.script.run`).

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

### Endpoints públicos reales (`src/backend/*.gs`)
- **Sistema:** `apiPing()`, `ensureSchemaReady()`, `sincronizarEstructuraSheets()`, `inicializarEstructuraSheets()`.
- **Auth (`AuthService.gs`):** `loginUsuario(username, password)`, `cerrarSesion(token)`, `refrescarSesion(token)`, `cambiarPassword(token, passwordActual, passwordNueva)`.
- **Presupuestos y Subtipologías (`ConfigService.gs`):** `listarPresupuestos(token)`, `obtenerConfiguracion(token)`, `guardarPresupuesto(token, presupuestoData)`, `eliminarPresupuesto(token, presupuestoId, forzarPartidas)`, `guardarSubtipologia(token, subData)`, `reordenarPrioridades(token, presupuestoId, idsOrdenados)`, `eliminarSubtipologia(token, subtipologiaId)`.
- **Personas (`PersonasService.gs`):** `listarPersonasResumen(token)`, `guardarPersona(token, personaData)`, `eliminarPersona(token, personaId, forzarConPagos)`.
- **Pagos e Historial (`PagosService.gs`):** `previsualizarDistribucion(token, personaId, importe)`, `obtenerMovimientoPago(token, movimientoId)`, `registrarPago(token, pagoPayload)`, `actualizarPago(token, movimientoId, pagoPayload)`, `eliminarMovimientoPago(token, movimientoId)`, `listarHistorialPagos(token, filtros)`.
- **Auditoría (`AuditService.gs`):** `listarAuditoria(token, filtros)`.
