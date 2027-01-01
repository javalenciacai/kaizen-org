# kaizen-org v0.5.25 · 2027-01-01

## Resumen

La herramienta de grafo de código que el método exige guarda un índice por cada worktree o espacio de trabajo donde se indexa, y ese índice no se borra al cerrar el worktree. En una medición real, la caché de índices llegó a unos 16 GB en un disco de 194 GB al 85 %, con 244 índices por espacio de trabajo y unos 181 (cerca de 3,7 GB) sin worktree vivo. Ninguna regla ni limpieza lo cubría.

## Qué cambia para quien opera el método

Quien indexa un worktree efímero elimina ese índice (`delete_project` del MCP de grafo) al cerrar la tarea, antes de eliminar el worktree. Conviene indexar solo el repositorio base para lectura y estructura, sin indexar cada worktree de validación. El diff local de un worktree objetivo se verifica con `git` en ese worktree, porque `detect_changes` recibe un solo proyecto y no ve los cambios sin commit de otro directorio.

El diagnóstico diario de recursos mide el tamaño total de la caché de índices y cuántos índices no tienen worktree vivo. Si supera un umbral (por ejemplo, más de 5 GB o más de 50 huérfanos) lo escala como propuesta a Bloque C, porque la limpieza automática de índices ajenos requiere decisión del Owner.

El brief y el acta de entrega de todo worker incluyen la línea `indice de grafo: eliminado|no aplica`. `python3 scripts/check_kaizen.py` verifica la regla y ambas líneas.

## Qué NO cambia

La Constitución, la Matriz de Autonomía (ningún permiso ni lista de permitidos), los perfiles, el plugin y el catálogo quedan intactos. No se borra ningún índice existente: la limpieza de índices ajenos queda como propuesta para el Owner.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sobre el commit de esta versión.
