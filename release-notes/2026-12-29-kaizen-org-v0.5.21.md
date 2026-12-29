# kaizen-org v0.5.21 · 2026-12-29

## Resumen

Esta versión cierra tres fugas de higiene del directorio temporal compartido que se vieron en un solo día: el volumen creció unas 4 veces en 6 días por temporales de suites de verificación que nadie borraba, la limpieza semanal no alcanzaba lo reciente ni dejó alarma cuando abortó, y un supervisor persistente acumulaba zombis sin que el diagnóstico cerrara el ciclo.

## Qué cambia para quien opera el método

Los temporales ya no tienen un solo TTL. Los artefactos de verificación de una corrida (con prefijo propio) vencen a los 2 días, los marcadores y el estado de sesión a los 7, los instaladores superados se eliminan al actualizar y los 30 días quedan como techo. Cada proyecto que genera temporales de pruebas declara en su guía de verificación el `trap ... EXIT` que los borra; el diagnóstico diario cuenta como incumplimiento los directorios con prefijo de prueba de más de 1 día y lo reporta como señal para el Item del proyecto, sin borrado ciego.

Toda limpieza automática periódica escribe en cada corrida, incluso si aborta por tiempo de espera, un registro con `exit_code`, `aborted: true|false`, `freed_mb` y fecha. El diagnóstico diario la marca como FALLIDA si la última corrida abortó o el registro es más antiguo que 2 periodos, y una limpieza que aborta sin borrar no cuenta como limpieza.

Con 20 o más procesos zombi el diagnóstico levanta una alerta y, si el padre es un supervisor persistente que sigue sin recolectar a sus hijos tras avisar a su responsable, lo escala a Bloque C para un reinicio controlado y programado, con aviso previo y comprobación posterior.

`python3 scripts/check_kaizen.py` verifica ahora que estas reglas clave existan en `FLUJO-Y-COMPUERTAS.md`.

## Qué NO cambia

La Constitución, la Matriz de Autonomía (ningún permiso ni lista de permitidos), los perfiles, el plugin y el catálogo quedan intactos. No se cambia ninguna automatización: esta versión solo documenta la regla y su comprobación.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sobre el commit de esta versión. En las próximas 3 entregas, revisa los criterios del punto 41 de `KAIZEN.md`.
