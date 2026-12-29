# Plan 03 — Personas (Tope General/Manual), Pagos, Reparto por Prioridad e Historial

## 1. Contexto Previsto (Lectura mínima)
- Lee `contexto.md`, sección 3 de `docs/funcional_tecnico.md` y `docs/arquitectura.md`.
- Lee únicamente `src/backend/PersonasService.gs`, `src/backend/PagosService.gs` y firmas de `SheetsRepo.gs` y `ConfigService.gs`.

## 2. Objetivo
Implementar la lógica de negocio principal: gestión de personas con botón/modo **Tope General vs. Tope Manual**, algoritmo de **distribución automática de pagos según prioridades**, **eliminación física completa + auditoría** y consultas filtrables de **historial**.

## 3. Tareas Técnicas Detalladas

### 3.1. `src/backend/PersonasService.gs`
- `guardarPersona(token, personaData)`:
  - Valida `Nombre` obligatorio.
  - Valida `TipoTope` (`'GENERAL'` o `'MANUAL'`):
    - Si es `'GENERAL'`, fuerza `ObjetivoManual = 0`.
    - Si es `'MANUAL'`, exige `ObjetivoManual > 0`.
  - Alta o actualización bajo `withScriptLock` + registro en `Auditoria` (`INSERT` o `UPDATE` con snapshot).
- `eliminarPersona(token, personaId)`:
  - Elimina físicamente la fila de `Personas` y, si tiene movimientos en `Pagos`, permite decidir por flag `forzarConPagos`: por defecto bloquea si tiene pagos para evitar borrados accidentales, o si el usuario confirma borrado en cascada elimina sus pagos asociados y deja en `Auditoria` el snapshot completo de la persona y los pagos borrados.
- `listarPersonasResumen(token)`:
  - Calcula en una sola lectura eficiente de `Configuracion`, `Subtipologias`, `Personas` y `Pagos`:
    - `objetivoAplicado`: si `TipoTope === 'MANUAL'` usa `ObjetivoManual`; si `'GENERAL'` usa `OBJETIVO_MINIMO_GLOBAL`.
    - `totalPagado`: suma de `Pagos.Importe` de esa persona.
    - `faltante`: `Math.max(0, objetivoAplicado - totalPagado)` y `excedente`: `Math.max(0, totalPagado - objetivoAplicado)`.
    - `porcentaje`: porcentaje cubierto (`0..100+`).
    - `desgloseSubtipologias`: para cada subtipología activa (ordenada por prioridad), cuánto lleva pagado la persona, su tope de subtipología y cuánto le falta en esa subtipología.
  - Devuelve además totales globales del viaje (recaudado total, objetivo total del grupo, faltante total y progreso por subtipología a nivel grupo).

### 3.2. `src/backend/PagosService.gs`
- `calcularDistribucionAutomatica(personaId, importe)` (helper interno + endpoint `previsualizarDistribucion(token, personaId, importe)`):
  - Lee subtipologías activas ordenadas por `Prioridad` (`1, 2, 3...`) y lo ya pagado por `personaId` en cada una.
  - Reparte `importe` secuencialmente cubriendo el pendiente (`TopePorPersona - pagadoActual`) de la prioridad 1, luego prioridad 2, etc.
  - Si tras cubrir todas las subtipologías activas queda remanente (> 0), lo asigna a la última subtipología de la lista marcada con nota/aviso en la previsualización para que el admin pueda confirmarlo o redistribuirlo manualmente.
  - Redondea importes a 2 decimales (`Math.round(n * 100) / 100`) evitando descuadres por coma flotante (ajustando cualquier céntimo residual en el último tramo).
- `registrarPago(token, pagoPayload)`:
  - Acepta `{ personaId, importeTotal, fechaPago, metodoPago, concepto, distribucionCustom }`.
  - Si `distribucionCustom` viene informado desde el frontend (ej. usuario ajustó la vista previa), valida que la suma de líneas coincida exactamente con `importeTotal` (tolerancia 0.01 €); si no, aplica `calcularDistribucionAutomatica`.
  - Genera un `ID_Movimiento` común (`MOV_xxx`) e inserta una fila en `Pagos` por cada subtipología con `Importe > 0`, registrando un evento `INSERT` en `Auditoria` con el desglose completo.
- `actualizarPago(token, movimientoId, pagoPayload)`:
  - Reemplaza las líneas de ese `ID_Movimiento` bajo `withScriptLock` y guarda en `Auditoria` (`UPDATE`: estado anterior -> estado nuevo).
- `eliminarMovimientoPago(token, movimientoId)`:
  - **Eliminación física completa** de todas las filas de `Pagos` que pertenezcan a `ID_Movimiento`.
  - Guarda obligatoriamente en `Auditoria` (`DELETE`, entidad `Pago`, `movimientoId`) el snapshot completo de las filas eliminadas antes de borrarlas.
- `listarHistorialPagos(token, filtros)`:
  - Agrupa o devuelve los pagos con `personaNombre`, `subtipologiaNombre`, `fechaPago`, `fechaHoraRegistro`, `importe`, `metodoPago`, `concepto`, `idMovimiento`.
  - Soporta filtros: `personaId` (vacío/`'TODAS'` = todas las personas), `subtipologiaId`, `fechaDesde`, `fechaHasta`.

## 4. Criterios de Aceptación
- [ ] Al crear una persona con `TipoTope = 'GENERAL'` hereda el tope global; con `'MANUAL'` usa su propio tope.
- [ ] El algoritmo de reparto respeta el orden exacto de `Prioridad` y cuadra los céntimos al total entregado.
- [ ] Eliminar un movimiento lo borra completamente de `Pagos` y deja registro íntegro en `Auditoria` con fecha y hora exacta.
- [ ] `listarHistorialPagos` permite consultar tanto una persona específica como todas las personas.
- [ ] Validación sintáctica local con Node `vm.Script` en verde.
