# kaizen-org v0.5.15 · 2026-12-20

## Resumen

Esta versión evita que la limpieza pase por alto worktrees que el orquestador no registra, fija quién edita un script operativo compartido para que nadie revierta en silencio el trabajo previo, y deja claro que actualizar un Item no equivale a contestar una pregunta de otro bot.

## Qué cambia para quien opera el método

La higiene de recursos cruza ahora tres fuentes en modo solo lectura: el registro del orquestador, `git worktree list` y los directorios de worktrees que existen en disco. Lo que aparece en disco y en ninguna de las otras dos se reporta como huérfano no registrado, con su tamaño, sin borrar nada: eliminarlo sigue exigiendo las cuatro salvaguardas de limpieza y una decisión explícita. Tras verificar la versión instalada de una herramienta, se elimina el paquete instalador temporal que se descargó y los directorios de QA vencidos. El diagnóstico de recursos cuenta además los procesos zombi, señal de que un proceso persistente no recolecta a sus hijos.

Cuando varios bots modifican el mismo script operativo compartido, cada traspaso designa un único escritor. Ese escritor relee el archivo vivo justo antes de editar, aplica un diff mínimo en lugar de reescribirlo desde una plantilla o instantánea, conserva un respaldo acotado y re-ejecuta las invariantes activas (alcance, solo lectura, idempotencia y poda) antes de cerrar. Los roles de infraestructura y limpieza lo siguen al coordinarse.

Una pregunta abierta de otro bot solo queda contestada con un `reply` explícito: resolver o actualizar el Item no avisa a quien preguntó, que esperaría hasta agotar el plazo de 2 horas hábiles. El ciclo diario audita también las corridas programadas que terminan en `dispatch_failed` sin salida legible y las que pierden su reporte porque el orquestador agrupó mensajes; la mitigación es una conversación dedicada por automatización. Las CLIs del runtime se invocan de forma directa, sin sustituciones de shell, variables ni cadenas largas, y separadas de los comandos puros de sandbox, para no romper la aprobación automática por prefijo. El brief y el acta de relevo incorporan recordatorios breves de estas comprobaciones.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, los perfiles y la línea canónica del veredicto quedan intactos. Los límites de autonomía son los mismos, el contrato binario de prechecks (`0` o `1`) sigue vigente y las comprobaciones de `check_kaizen.py` se comportan igual.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sin cambios en el script. En las próximas 3 entregas, revisa que no queden worktrees en disco sin conciliar ni instaladores superados, que ninguna corrección de un script compartido se revierta, que ninguna pregunta inter-bot agote su plazo con el Item ya resuelto y que ninguna corrida programada quede sin salida publicada.
