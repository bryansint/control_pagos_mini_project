# Plan 01 — Base de Datos (Google Sheets), Auditoría y Autenticación

## 1. Contexto Previsto (Lectura mínima)
- Lee `contexto.md`, `.agent/rules.md` y sección 3 de `docs/arquitectura.md`.
- Lee únicamente `src/backend/Config.gs`, `src/backend/Main.gs`, `src/backend/AuditService.gs` y `src/backend/AuthService.gs`.

## 2. Objetivo
Implementar la capa base de persistencia en Google Sheets, la inicialización automática de las 6 hojas (incluyendo `Carolina` / `1234`), el servicio de auditoría inmutable y el sistema de login con token temporal de **1 hora máximo**.

## 3. Tareas Técnicas Detalladas

### 3.1. Crear `src/backend/SheetsRepo.gs`
- Implementar helpers reutilizables para evitar duplicación de código en los servicios:
  - `withScriptLock(fn)`: adquiere `LockService.getScriptLock().waitLock(10000)` y libera en `finally`.
  - `readSheetObjects(sheetName)`: lee `getDataRange().getValues()`, toma la fila 1 como cabeceras y devuelve un array de objetos `{ _rowNumber, ...columnas }`.
  - `appendSheetObject(sheetName, obj)`: escribe una fila alineada exactamente al orden de cabeceras de la hoja.
  - `updateSheetRowById(sheetName, idColName, idValue, partialObj)`: actualiza solo las columnas modificadas en la fila encontrada.
  - `deleteSheetRowById(sheetName, idColName, idValue)`: busca la fila, devuelve el objeto eliminado (para auditarlo) y ejecuta `sheet.deleteRow(rowNumber)`.
  - `formatDateMadrid(date, pattern)` y `buildResponse(ok, code, message, data)`.

### 3.2. Actualizar `src/backend/Config.gs` y `src/backend/Main.gs`
- Definir en `Config.gs` las constantes de cabeceras exactas de las 6 hojas (`SHEET_HEADERS`), TTL de sesión (`SESSION_TTL_SECONDS: 3600`) y respuestas estándar (`RESPONSE_CODES`).
- Actualizar `inicializarEstructuraSheets()` en `Main.gs`:
  - Crear las 6 hojas si no existen (`Configuracion`, `Usuarios`, `Subtipologias`, `Personas`, `Pagos`, `Auditoria`).
  - Si una hoja está vacía (sin fila 1), escribir sus cabeceras en negrita y congelar la fila 1 (`setFrozenRows(1)`).
  - Si `Configuracion` no tiene filas de datos, insertar valores por defecto: `OBJETIVO_MINIMO_GLOBAL = 500`, `MONEDA = EUR`, `NOMBRE_VIAJE = Viaje a Turquía`.
  - Si `Usuarios` no tiene a `Carolina`, crear el usuario `Carolina` con `Rol = 'admin'`, `Activo = true`, `Salt` aleatorio y `PasswordHash` SHA-256 (`1234`).
  - Registrar evento `CONFIG` en `Auditoria` al inicializar.

### 3.3. Completar `src/backend/AuditService.gs`
- Refactorizar `registrarAuditoria(accion, entidad, entidadId, actor, detalleObj)` para usar `SheetsRepo` (o escritura segura dentro de lock), guardando `ID_Evento` (UUID), `Fecha` (`yyyy-MM-dd`), `Hora` (`HH:mm:ss`), `Actor`, `Accion`, `Entidad`, `ID_Entidad` y `Detalle` (JSON serializado).
- Implementar `listarAuditoria(token, filtros)` (requiere sesión admin válida) para devolver eventos ordenados del más reciente al más antiguo, filtrables por `accion`, `entidad` o texto.

### 3.4. Completar `src/backend/AuthService.gs`
- Implementar `hashPassword(password, salt)` usando `Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + password, Utilities.Charset.UTF_8)` convertido a hexadecimal.
- Implementar `loginUsuario(username, password)`:
  - Verificar credenciales en hoja `Usuarios` (`Activo === true`).
  - Generar `token = Utilities.getUuid()`, guardarlo en `CacheService.getScriptCache().put('SESION_' + token, JSON.stringify({ usuario, rol, expiraEn }), 3600)` (máximo 1 hora).
  - Registrar evento `LOGIN` en `Auditoria`.
  - Devolver `{ ok: true, data: { token, usuario, rol, ttlSeconds: 3600 } }`.
- Implementar `validarSesionAdmin(token, renovar)`:
  - Leer de `CacheService`; si existe y `rol === 'admin'`, renovar TTL a `3600` segundos cuando `renovar !== false` (sliding window de 1h). Si no existe, devolver `UNAUTHORIZED`.
- Implementar `refrescarSesion(token)`, `cerrarSesion(token)` (borra la clave de `CacheService`) y `cambiarPassword(token, passwordActual, passwordNueva)`.

## 4. Criterios de Aceptación
- [ ] `inicializarEstructuraSheets()` es idempotente (si se ejecuta dos veces no duplica cabeceras ni usuarios).
- [ ] `Carolina` / `1234` queda creada con hash SHA-256 + salt (nunca en texto plano).
- [ ] Un token caducado o inexistente en `CacheService` bloquea cualquier función protegida con `UNAUTHORIZED`.
- [ ] `Auditoria` guarda fecha exacta (`yyyy-MM-dd`) y hora exacta (`HH:mm:ss`).
- [ ] Todos los archivos `.gs` pasan validación sintáctica con Node `vm.Script`.
