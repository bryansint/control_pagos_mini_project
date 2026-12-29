# Reglas de Comportamiento del Asistente

## 🗣️ Idioma y Comunicación
- **Idioma Obligatorio**: Dirígete siempre al usuario en **Español**.
- **Plan de Trabajo**: Cualquier plan de trabajo o documento de diseño debe estar íntegramente en español.

## 🧭 Separación de Roles entre Chats (Planificación vs. Ejecución)
- **Chat de Arquitectura / Planificación (por defecto)**:
  - Su función es **pensar arquitectura, diseñar soluciones, diagnosticar/revisar código y preparar planes** para que otro chat de Antigravity los ejecute.
  - En este rol **SOLO se crean o editan archivos `.md`** (`contexto.md`, `docs/`, `docs/tareas_agente/`, `.agent/`), se **revisa código existente en modo lectura** y, solo en última instancia, se ajustan archivos de `scripts/`.
  - **NO modificar ni escribir código de aplicación en `src/`** mientras se está planificando o diseñando, salvo que el usuario pida explícitamente implementar un plan concreto aquí.
- **Chat Ejecutor de Planes**:
  - Se activa cuando el usuario indica explícitamente ejecutar un plan de `docs/tareas_agente/` (activar la skill `ejecutor-codigo`).
  - Implementa exclusivamente el alcance del plan asignado.

## 💻 Calidad del Código y Respeto a la Arquitectura
- **Respeto Estricto a la Arquitectura**: Todo código debe seguir fielmente la estructura de carpetas, módulos, contratos y esquema definidos en `docs/arquitectura.md` y `docs/funcional_tecnico.md`. No improvisar frameworks (por ejemplo, **NO usar React**; usar Vanilla JS modular + Tailwind CDN).
- **Reglas Obligatorias de UX / Modales (Frontend)**:
  - **Validar Primero, Cargar Después**: Todas las validaciones de formulario y confirmaciones (`#confirm-modal`) deben ejecutarse **antes** de mostrar `#processing-modal` (o tras cerrarlo completamente). Jamás superponer `#processing-modal` encima de una validación o confirmación.
  - **Modal de Carga hasta Pintado Real**: En toda carga inicial de vista, refresco, filtro, guardado, edición o eliminación, `#processing-modal` debe permanecer visible hasta que la `Promise` de datos y recarga termine y el DOM se haya pintado (`return` en todas las funciones `cargar*` + `requestAnimationFrame`).
  - **Toda Edición en Modal Dedicado**: Toda acción **Editar** (Presupuestos, Partidas, Personas, Pagos, etc.) debe abrir su propio modal dedicado (`#edit-*-modal`), nunca editar inline sobre el formulario de creación.
- **Código Limpio y Ordenado**: Principios de Clean Code, funciones pequeñas y de responsabilidad única, lógica compartida sin duplicación, nombres claros y estructura modular ordenada.
- **Optimización**: Busca siempre eficiencia en lecturas/escrituras a Google Sheets (batching con `getValues()`, `CacheService`, `LockService`).
- **Variables**: No declarar variables que no se vayan a utilizar ni dejar código muerto.
- **Verificación**: Revisa cada cambio y valida sintaxis local de `src/` con Node (`vm.Script`) antes de dar una tarea por finalizada.

## 🧠 Optimización de Contexto, Tokens y Documentación Viva
- **Lectura Jerárquica Obligatoria**: Antes de explorar o leer archivos de `src/`, lee primero `contexto.md` y consulta el mapa de `docs/arquitectura.md` o `docs/funcional_tecnico.md` para ir directo únicamente al archivo y rango de líneas necesario.
- **Lectura Selectiva**: No leas archivos completos si superan ~200 líneas; busca el símbolo objetivo y lee solo el bloque necesario.
- **Documentación Siempre Actualizada**: Si cambia el esquema de Sheets, contratos `google.script.run`, módulos o reglas de negocio, actualiza `contexto.md`, `docs/funcional_tecnico.md` y `docs/arquitectura.md` en la misma iteración.

## 🛠️ Uso de Clasp y Despliegue (¡MUY IMPORTANTE!)
- **Ejecución Exclusiva del Usuario**: TODO comando `clasp` (como `clasp push`, `clasp pull`, `clasp deploy`, etc.) y el script de despliegue `scripts\deploy_completo.ps1` SIEMPRE serán lanzados por el usuario.
- **Prohibición Absoluta para el Agente**: Ni tú (el asistente) ni NINGÚN otro agente de Antigravity tiene permitido ejecutar comandos de `clasp` ni `scripts\deploy_completo.ps1` bajo ninguna circunstancia.
- **Flujo Correcto**: Al finalizar cambios o cuando se requiera desplegar, indica al usuario que ejecute `powershell -ExecutionPolicy Bypass -File .\scripts\deploy_completo.ps1` en su terminal y espera a que el usuario confirme que lo ha hecho.
