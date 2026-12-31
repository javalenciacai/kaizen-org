# kaizen-org v0.5.24 · 2026-12-31

## Resumen

Una limpieza periódica del directorio temporal corría semanalmente y aplicaba un TTL de 2 días a los artefactos de QA y verificación. Tras una corrida real que dejó el temporal en unos 4,7 GiB, volvió a unos 12,7 GiB en 2 días, con miles de entradas nuevas por día (clones desechables de revisión y directorios de trazas de pruebas). La causa raíz es que, con cadencia semanal, un TTL de 2 días no acota el pico: el pico lo marca la cadencia, no el TTL.

## Qué cambia para quien opera el método

La frecuencia de una limpieza periódica debe ser menor o igual que el TTL de la clase más corta que borra. Una limpieza semanal con una clase de 2 días de TTL es un incumplimiento de cadencia.

Todo incumplimiento de cadencia se reporta en el diagnóstico diario y se escala a Bloque C, aunque el disco esté estable: ajustar la frecuencia o añadir una pasada ligera diaria solo de la clase de QA. Nunca se resuelve con un borrado ciego. Que la tasa de crecimiento medida entre ciclos proyecte superar el umbral de disco antes de la próxima corrida solo agrava la urgencia; no es condición para escalar. El worker revisor o juez que clona para verificar ya estaba cubierto por la regla general de temporales propios (subdirectorio con prefijo propio, borrado al emitir el veredicto).

`python3 scripts/check_kaizen.py` verifica ahora que esta regla exista en `FLUJO-Y-COMPUERTAS.md`.

## Qué NO cambia

La Constitución, la Matriz de Autonomía (ningún permiso ni lista de permitidos), los perfiles, el plugin y el catálogo quedan intactos. No se cambia ninguna automatización: esta versión solo documenta la regla y su comprobación.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sobre el commit de esta versión. En las próximas 3 entregas, revisa los criterios del punto 42 de `KAIZEN.md`.
