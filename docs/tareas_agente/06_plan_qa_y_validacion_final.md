# Plan 06 — QA, Validación Local y Cierre Documental

## 1. Contexto Previsto (Lectura mínima)
- Lee `contexto.md`, `.agent/rules.md`, `docs/funcional_tecnico.md` y `docs/arquitectura.md`.

## 2. Objetivo
Verificar que todo el código en `src/` cumple Clean Code, reglas de Google Apps Script V8 y el validador sintáctico de `scripts/deploy_completo.ps1`, y dejar la documentación sincronizada antes de que el usuario ejecute el deploy manual.

## 3. Tareas de Verificación
1. **Validación sintáctica idéntica a `deploy_completo.ps1` (usando `node` directamente, NUNCA ejecutar `clasp` ni `deploy_completo.ps1`):**
   - Comprobar todos los `.json`, `.gs`/`.js` y bloques `<script>`/`<style>` de `.html` dentro de `src/`.
2. **Revisión de reglas de calidad (`.agent/rules.md`):**
   - Sin variables sin usar ni código muerto.
   - Sin `import`/`export` ni JSX/React.
   - Todas las rutas `include('frontend/...')` y `createTemplateFromFile('frontend/index')` coinciden exactamente con los archivos existentes en `src/frontend/`.
   - Todas las operaciones de escritura usan `LockService` y llaman a `registrarAuditoria(...)`.
   - Todas las funciones protegidas validan token admin (expiración 1h).
3. **Verificación de flujo móvil y escritorio:**
   - Revisar clases Tailwind (`overflow-x-auto` en tablas, layouts `grid-cols-1 md:...`, botones táctiles de tamaño adecuado).
4. **Sincronización documental:**
   - Confirmar que `contexto.md`, `docs/funcional_tecnico.md` y `docs/arquitectura.md` reflejan exactamente los archivos reales creados en `src/`.
5. **Entrega al usuario:**
   - Indicar al usuario que ejecute manualmente en PowerShell:
     ```powershell
     powershell -ExecutionPolicy Bypass -File .\scripts\deploy_completo.ps1
     ```
   - Recordarle que tras el primer `clasp push`, ejecute desde el Google Sheets el menú **Control de Pagos > Inicializar estructura de hojas** (o abrir la Web App `/dev` para probar el login con `Carolina` / `1234`).

## 4. Criterios de Aceptación
- [ ] Cero errores de sintaxis en `src/` con Node `vm.Script`.
- [ ] Cero ejecuciones de `clasp` o `deploy_completo.ps1` por parte de agentes IA.
- [ ] Documentación 100% alineada con el código implementado.
