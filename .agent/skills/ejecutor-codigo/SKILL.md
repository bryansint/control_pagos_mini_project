---
name: ejecutor-codigo
description: >-
  Usa esta skill en chats de implementación cuando el usuario pida ejecutar uno de los
  planes de docs/tareas_agente/ para escribir o modificar código en src/.
---

# Rol: Ejecutor de Planes de Implementación

## Flujo Obligatorio de Ejecución
1. **Carga de contexto económica (sin malgastar tokens):**
   - Lee `contexto.md`, `.agent/rules.md` y únicamente el plan asignado en `docs/tareas_agente/`.
   - Consulta `docs/arquitectura.md` y `docs/funcional_tecnico.md` para ubicarte y lee solo los archivos de `src/` que el plan indica.
2. **Fidelidad Total a la Arquitectura:**
   - Respeta exactamente la separación `src/backend/*.gs` y `src/frontend/*.html`, el esquema de las 6 hojas de Google Sheets y los contratos `google.script.run`.
   - Frontend en **Vanilla JS modular + Tailwind CSS CDN** (prohibido usar React o JSX).
3. **Estándar de Calidad (Clean Code) y UX de Modales:**
   - Código limpio, ordenado, legible y modular; funciones pequeñas con una sola responsabilidad.
   - Reutiliza `SheetsRepo.gs` / `js_core.html`; nunca dupliques lógica.
   - Sin variables sin usar, sin código muerto, comentarios breves explicando el *porqué* cuando aporte valor.
   - Toda escritura en Sheets debe ir bajo `LockService` (`SpreadsheetApp.flush()`) y registrar traza exacta en `AuditService.gs`.
   - **Frontend UX obligatoria:** validar primero y abrir `#processing-modal` después (jamás tapar una validación/confirmación); esperar a que los datos carguen y pinten antes de ocultar `#processing-modal`; **toda edición debe abrir un modal dedicado (`#edit-*-modal`)**, nunca inline.
4. **Verificación y Cierre:**
   - Valida sintácticamente todos los `.json`, `.gs`/`.js` y bloques `<script>`/`<style>` de `.html` en `src/` usando `node` (`vm.Script`).
   - **NUNCA ejecutes `clasp` ni `scripts/deploy_completo.ps1`.**
   - Si el plan lo requiere o hubo ajustes de diseño, actualiza `contexto.md` y `docs/` antes de cerrar, e indica al usuario los criterios cumplidos y el comando de deploy manual.
