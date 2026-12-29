# Índice de Planes de Implementación (`docs/tareas_agente/`)

> **Instrucciones para el usuario y la IA:** Ejecuta estos planes **en orden secuencial**. Cada plan está diseñado para consumirse con el mínimo gasto de tokens posible leyendo primero `contexto.md` y el apartado correspondiente de `docs/arquitectura.md` y `docs/funcional_tecnico.md`.

## Orden de Ejecución

| Orden | Plan | Alcance principal | Dependencias |
|---|---|---|---|
| **01** | [01_plan_base_datos_y_auth.md](01_plan_base_datos_y_auth.md) | `SheetsRepo.gs`, inicialización de las 6 hojas en `Main.gs`, `AuditService.gs` y `AuthService.gs` (login + token 1h + usuario `Carolina`/`1234`). | Ninguna |
| **02** | [02_plan_config_y_subtipologias.md](02_plan_config_y_subtipologias.md) | `ConfigService.gs`: tope global por persona, CRUD de subtipologías y reordenamiento de prioridades. | Plan 01 |
| **03** | [03_plan_personas_y_pagos.md](03_plan_personas_y_pagos.md) | `PersonasService.gs` (tope General/Manual) + `PagosService.gs` (reparto por prioridad, borrado físico + auditoría, historial filtrable). | Plan 01 y 02 |
| **04** | [04_plan_frontend_shell_y_login.md](04_plan_frontend_shell_y_login.md) | Shell `HtmlService` modular con Tailwind CDN mobile-first, pantalla Login, auto-cierre de sesión a la hora (1h) y navegación responsiva. | Plan 01 |
| **05** | [05_plan_frontend_vistas_operativas.md](05_plan_frontend_vistas_operativas.md) | Vistas `Resumen`, `Registrar Pago`, `Historial / Auditoría` y `Ajustes Admin` (con botón General/Manual y prioridades ordenables). | Planes 02, 03 y 04 |
| **06** | [06_plan_qa_y_validacion_final.md](06_plan_qa_y_validacion_final.md) | Validación sintáctica completa en `src/`, revisión de reglas GAS V8, sincronización de documentación y preparación para deploy manual. | Planes 01–05 |

## Regla de Oro para Cualquier Agente que Ejecute un Plan
1. Usar la skill `ejecutor-codigo` (`.agent/skills/ejecutor-codigo/SKILL.md`), leer `contexto.md` y `.agent/rules.md` al iniciar.
2. **NO** usar React ni JSX; respetar Vanilla JS modular + Tailwind CDN y la arquitectura exacta de `docs/arquitectura.md`.
3. **NO** ejecutar `clasp` ni `scripts/deploy_completo.ps1` (solo el usuario los ejecuta).
4. Al terminar cada plan, validar la sintaxis de `src/` localmente con Node (`vm.Script`) y actualizar `contexto.md` / `docs/` si hubo cambios de arquitectura.

## Prompt Sugerido para Lanzar un Plan en Otro Chat de Antigravity
> *"Usa la skill `ejecutor-codigo`, lee `@contexto.md` y ejecuta paso a paso el plan `@docs/tareas_agente/01_plan_base_datos_y_auth.md`."*
