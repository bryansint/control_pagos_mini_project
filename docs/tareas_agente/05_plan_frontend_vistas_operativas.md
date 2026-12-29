# Plan 05 — Vistas Operativas del Frontend (Resumen, Pagos, Historial y Ajustes)

## 1. Contexto Previsto (Lectura mínima)
- Lee `contexto.md`, sección 3 y 4 de `docs/funcional_tecnico.md` y `docs/arquitectura.md`.
- Lee `src/frontend/js_core.html` y las vistas parciales correspondientes a medida que implementes cada módulo.

## 2. Objetivo
Implementar las 4 pantallas funcionales en Vanilla JS + Tailwind CSS mobile-first conectadas al backend real (`ConfigService`, `PersonasService`, `PagosService`, `AuditService`).

## 3. Tareas Técnicas Detalladas

### 3.1. Vista `Resumen` (`view_resumen.html` + `js_resumen_pagos.html`)
- **Tarjetas KPI globales:** Total recaudado, Objetivo total del grupo, Total pendiente, N.º de personas al día vs. pendientes.
- **Progreso por subtipología:** Barra de progreso por cada subtipología activa (recaudado vs. objetivo grupal).
- **Listado de personas (responsivo: tabla en desktop / tarjetas en móvil):**
  - Muestra Nombre, Badge de tope (`General` o `Manual`), Objetivo aplicado, Ingresado, Faltante y barra de progreso `%`.
  - Botón/desplegable por persona para ver su desglose por subtipología y acceso rápido a **"Registrar pago"** para esa persona o **"Ver historial"**.

### 3.2. Vista `Registrar Pago` (`view_pagos.html` + `js_resumen_pagos.html`)
- Selector de persona (con indicador de cuánto le falta actualmente), campo de importe (`€`), fecha del pago (hoy por defecto), método de pago (`Bizum`, `Efectivo`, `Transferencia`, `Otro`) y concepto.
- **Vista previa en tiempo real del reparto por prioridad:**
  - Al indicar persona e importe, llama a `previsualizarDistribucion(token, personaId, importe)` (con debounce) y muestra cuánto va a cada subtipología según la prioridad configurada.
  - Permitir al admin editar manualmente las cantidades de esa vista previa antes de confirmar (validando que la suma iguale el importe total).

### 3.3. Vista `Historial y Auditoría` (`view_historial.html` + `js_historial_config.html`)
- Conmutador superior entre **Historial de Pagos** y **Auditoría del Sistema**:
  - **Historial de Pagos:** Selector de persona (`Todas las personas` o una persona específica), filtro por subtipología, rango de fechas (`Desde` / `Hasta`) y totalizador del filtro actual. Cada movimiento muestra su desglose, fecha/hora exacta, y acciones **Editar** o **Eliminar** (con confirmación explícita avisando que se borrará de `Pagos` quedando registrado en `Auditoria`).
  - **Auditoría:** Listado cronológico inverso con fecha exacta, hora exacta, actor, acción (`INSERT`, `UPDATE`, `DELETE`, `CONFIG`, `LOGIN`), entidad y detalle legible del cambio.

### 3.4. Vista `Ajustes Admin` (`view_config.html` + `js_historial_config.html`)
- **Configuración del viaje:** Editar `OBJETIVO_MINIMO_GLOBAL`, `NOMBRE_VIAJE`, `MONEDA`.
- **Subtipologías y Prioridades:** Crear/editar/activar subtipologías y **botones Subir / Bajar prioridad** para decidir directamente desde la UI el orden de reparto automático (guardado con `reordenarPrioridades`).
- **Gestión de Personas:** Crear/editar/eliminar personas. Debe incluir de forma destacada el **botón/toggle `Tope General` vs. `Tope Manual`**:
  - Al marcar `Tope General`, el input de importe manual se oculta/bloquea mostrando el tope global vigente.
  - Al marcar `Tope Manual`, se habilita el input numérico para especificar el tope particular de esa persona.
- **Seguridad:** Formulario simple para cambiar la contraseña del usuario actual (`Carolina`).

## 4. Criterios de Aceptación
- [ ] Todas las vistas son usables cómodamente desde móvil (sin desbordamientos horizontales) y escritorio.
- [ ] El botón/toggle **General / Manual** funciona al crear y al editar una persona.
- [ ] El reordenamiento de prioridades de subtipologías desde UI impacta inmediatamente en el siguiente reparto automático.
- [ ] El historial permite filtrar tanto por una persona concreta como por todas.
- [ ] Borrar un movimiento lo elimina de la vista/hoja de pagos y aparece de inmediato en el visor de Auditoría con fecha y hora exacta.
