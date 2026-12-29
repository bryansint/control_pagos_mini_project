# Plan 02 — Configuración del Viaje y Subtipologías con Prioridades

## 1. Contexto Previsto (Lectura mínima)
- Lee `contexto.md`, sección 3 de `docs/funcional_tecnico.md` y `docs/arquitectura.md`.
- Lee únicamente `src/backend/ConfigService.gs`, `src/backend/SheetsRepo.gs` y `src/backend/AuthService.gs` (solo firmas).

## 2. Objetivo
Implementar `ConfigService.gs` para gestionar el tope mínimo global por persona, la moneda/nombre del viaje y el CRUD completo de subtipologías de pago junto con el reordenamiento de prioridades desde el frontend.

## 3. Tareas Técnicas Detalladas

### 3.1. Configuración global (`Configuracion`)
- `obtenerConfiguracion(token)`:
  - Valida sesión admin (`validarSesionAdmin(token)`).
  - Lee `Configuracion` (`OBJETIVO_MINIMO_GLOBAL`, `MONEDA`, `NOMBRE_VIAJE`) y `Subtipologias` ordenadas por `Prioridad` ascendente.
  - Devuelve también la suma calculada de `TopePorPersona` de las subtipologías activas para informar al admin si coincide o difiere del tope global.
- `guardarConfiguracionGlobal(token, payload)`:
  - Valida `OBJETIVO_MINIMO_GLOBAL > 0`, `MONEDA` y `NOMBRE_VIAJE`.
  - Actualiza `Configuracion` bajo `withScriptLock`.
  - Registra `CONFIG` / `UPDATE` en `Auditoria` con valores anteriores y nuevos.

### 3.2. Gestión de Subtipologías (`Subtipologias`)
- `guardarSubtipologia(token, subData)`:
  - Campos: `ID` (si viene vacío, genera `'SUB_' + Utilities.getUuid().slice(0, 8)`), `Nombre`, `TopePorPersona` (>= 0), `Prioridad` (si es alta, asignar siguiente prioridad disponible), `Activa` (boolean).
  - Valida que no exista otra subtipología activa con el mismo nombre (case-insensitive).
  - Ejecuta `INSERT` o `UPDATE` bajo `withScriptLock` y registra en `Auditoria` (`INSERT` o `UPDATE` con snapshot).
- `reordenarPrioridades(token, idsOrdenados)`:
  - Recibe un array ordenado de `ID`s desde el frontend (`['SUB_a', 'SUB_b', ...]`).
  - Actualiza la columna `Prioridad` (`1, 2, 3...`) de cada subtipología en `Subtipologias` bajo `withScriptLock`.
  - Registra evento `CONFIG` en `Auditoria` detallando el nuevo orden de prioridades.
- `eliminarSubtipologia(token, subtipologiaId)`:
  - Verifica si existen pagos en `Pagos` referenciando `ID_Subtipologia === subtipologiaId`.
  - Si existen pagos asociados, rechaza el borrado físico con mensaje claro recomendando desactivarla (`Activa = false`) o reasignar esos pagos antes (protegiendo integridad referencial); si no tiene pagos, la elimina físicamente, recompacta prioridades y registra `DELETE` en `Auditoria`.

## 4. Criterios de Aceptación
- [ ] El admin puede cambiar el tope mínimo global (ej. 500 €) y queda auditado.
- [ ] Las subtipologías se devuelven siempre ordenadas por `Prioridad` ascendente.
- [ ] `reordenarPrioridades` persiste el orden exacto elegido desde el frontend y deja traza en `Auditoria`.
- [ ] No se puede eliminar físicamente una subtipología que ya tiene pagos asociados (se protege la integridad de `Pagos`).
- [ ] Validación sintáctica local con Node `vm.Script` en verde.
