# kaizen-org v0.5.22 · 2026-12-29

## Resumen

Una medición de las últimas 48 horas mostró que los agentes casi no usaban el grafo de código (`codebase`) ni la memoria (`engram`) aunque estuvieran configurados. Esta versión convierte su uso en una obligación del método, con una prueba que se puede comprobar en cada entrega.

## Qué cambia para quien opera el método

Todo agente, sea cual sea su harness y su máquina, debe usar engram y codebase. Al empezar indexa su worktree con `index_repository` (un worktree nuevo no está indexado y el grafo no lo encuentra hasta entonces) y recupera contexto con `mem_context` y `mem_search`. Antes de explorar con `grep` consulta el grafo. Al cerrar guarda con `mem_save` lo duradero.

La plantilla de brief de los workers incluye ahora esa obligación y un criterio de cierre nuevo: el acta de entrega y el `worker_done` llevan una línea de evidencia de uso. Un reporte sin esa línea no cierra el Item. Si la tarea no tiene código o contexto aplicable, anota «no aplica con motivo» por herramienta. Si un MCP no está disponible, lo declara con el motivo y lo reporta como fricción.

`python3 scripts/check_kaizen.py` verifica que la regla, la plantilla de brief y el acta conserven la obligación.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, los perfiles, el plugin y el catálogo quedan intactos. Esta versión no cambia la configuración de ningún bot, harness ni máquina: activar MCP en otros bots, configurarlos en otros harness, instalar hooks de arranque o indexar automáticamente los worktrees son cambios de Bloque C y requieren la aprobación del Owner.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sobre el commit de esta versión. En las próximas entregas, comprueba que cada acta traiga la línea de evidencia de uso.
