# Plan 04 — Frontend Shell, Diseño Mobile-First (Tailwind) y Sesión de 1 Hora

## 1. Contexto Previsto (Lectura mínima)
- Lee `contexto.md`, sección 1 y 2 de `docs/funcional_tecnico.md` y `docs/arquitectura.md`.
- Lee únicamente `src/frontend/index.html`, `src/frontend/styles.html`, `src/frontend/app.html` y `src/backend/Main.gs`.

## 2. Objetivo
Construir la estructura modular del frontend en `src/frontend/` usando **Vanilla JS + Tailwind CSS CDN** (**sin React**), 100% responsiva para móvil y escritorio, junto con el flujo completo de login y caducidad automática de sesión tras **1 hora de inactividad**.

## 3. Tareas Técnicas Detalladas

### 3.1. Refactor modular de parciales HTML en `src/frontend/`
Dividir el frontend según `docs/arquitectura.md` para que cada vista sea corta y fácil de mantener:
- `src/frontend/index.html`:
  - Meta viewport móvil (`width=device-width, initial-scale=1.0`).
  - Tailwind CSS CDN (`<script src="https://cdn.tailwindcss.com"></script>`).
  - Inclusión de `frontend/styles`, `frontend/view_login`, shell de navegación responsiva (`topbar` en escritorio + barra/menú móvil cómodo táctilmente), las 4 vistas (`view_resumen`, `view_pagos`, `view_historial`, `view_config`), contenedor de toasts/modales y los scripts (`js_core`, `js_resumen_pagos`, `js_historial_config`).
  - Eliminar `src/frontend/app.html` si se sustituye por los 3 archivos `js_*.html` definidos en `docs/arquitectura.md` (o mantener todo documentado en `arquitectura.md`).
- `src/frontend/styles.html`:
  - Ajustes mínimos complementarios a Tailwind (scrollbars suaves, transiciones, spinners, safe-area en móvil).
- Crear vistas parciales placeholder listas para el Plan 05: `view_login.html`, `view_resumen.html`, `view_pagos.html`, `view_historial.html`, `view_config.html`.

### 3.2. `src/frontend/js_core.html`
- `AppState`: `token`, `usuario`, `rol`, `configCache`, `personasCache`, `lastActivityAt`.
- `callServer(methodName, ...args)`:
  - Envoltorio Promise sobre `google.script.run` con manejo de loading global/local.
  - Si el backend responde `code === 'UNAUTHORIZED'`, disparar cierre de sesión automático con aviso *"Tu sesión ha expirado por inactividad (1 hora)"*.
- **Control de sesión de 1 hora en cliente:**
  - Guardar `token` y `lastActivity` en `sessionStorage` (opcional dentro de la pestaña para sobrevivir a F5 si está dentro de la hora, o limpiar al cerrar pestaña).
  - Escuchar eventos de actividad (`click`, `keydown`, `touchstart`, `scroll` throttled) que actualizan `lastActivityAt`.
  - Intervalo cada 30 segundos: si `(Date.now() - AppState.lastActivityAt) >= 3600000` (1 hora), llamar `cerrarSesion` (si aplica), limpiar estado, ocultar `#view-main` y mostrar `#view-login` automáticamente.
- Sistema de notificaciones (`showToast(tipo, mensaje)`) y modal de confirmación reutilizable (`confirmAction(titulo, mensaje)`).

### 3.3. `src/frontend/view_login.html`
- Tarjeta mobile-first centrada con usuario, contraseña (botón mostrar/ocultar), feedback de error claro y estado de carga en el botón *Entrar*.

## 4. Criterios de Aceptación
- [ ] **Cero React / Cero JSX**; todo en Vanilla JS + Tailwind CSS CDN.
- [ ] Todas las etiquetas `<script>` y `<style>` en cada `.html` están balanceadas y pasan `vm.Script` de Node (simulando el validador de `deploy_completo.ps1`).
- [ ] La navegación se adapta limpiamente en pantallas de 360px (móvil) y >1024px (escritorio).
- [ ] Tras 1 hora sin interacción/refresco, el sistema cierra la sesión automáticamente y exige login de nuevo.
