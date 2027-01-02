# Arranque de un bot con brecha de uso de engram y codebase

Plantilla de texto para el `SOUL.md` de un bot permanente al que `python3 scripts/medir_uso_bots.py` marca con brecha ([FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md) §6). Este repo no edita los `SOUL.md` reales: el Owner decide si la incorpora (`MUY ALTO`) y cuándo.

## Texto propuesto

> ### Primer paso de cada sesión
> 1. Antes de responder o de actuar, llama a `mem_context` (o `mem_search` con el tema del encargo) de engram. Es la primera llamada de herramienta de la sesión, también en sesiones automatizadas o sin interlocutor.
> 2. Si tu carpeta de trabajo o el proyecto del encargo tiene código: `index_repository` y una consulta del grafo (`search_graph` o `trace_path`) antes de explorar con `grep`.
> 3. Si no hay código, anótalo como `codebase: no aplica (<motivo>)`; no omitas la línea en silencio.
> 4. Al cerrar lo duradero, `mem_save` (decisiones con su porqué, causas raíz, restricciones reales; nada de secretos).
> 5. Si un MCP no responde, decláralo con el motivo y repórtalo como fricción.

Este primer paso **no sustituye** la obligación de un worker de consultar engram **y** codebase al empezar (con `index_repository`) ni su línea de evidencia de uso: es el mínimo de un bot permanente que no recibe un brief.

## Línea de evidencia (en el reporte o el acta)

`engram: <n> consultas y <n> guardados · codebase: <n> consultas, índice del worktree <sí|no|no aplica (<motivo>)>`

## Cómo se comprueba

`python3 scripts/medir_uso_bots.py --horas 48 --maquina <alias>` en cada máquina: sale con código 1 mientras algún bot tenga brecha. Solo lee nombres de herramienta y conteos del historial local de Claude Code (la ventana la decide la hora de cada evento; un resultado `parcial` indica que algún tope o descarte pudo ocultar un evento y no es una brecha concluyente; salida 2 = parcial sin brechas concluyentes); los bots de otros harness salen `sin_historial` y se miden con el panel MCP del plugin `kaizen-method`.
