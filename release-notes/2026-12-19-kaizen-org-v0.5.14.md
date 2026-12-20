# kaizen-org v0.5.14 · 2026-12-19

## Resumen

Esta versión hace que los prechecks de las automatizaciones no pierdan trabajo al consultarse dos veces, fija cómo se editan con seguridad las descripciones de PR y los comentarios, y añade señales para detectar corridas colgadas, límites de cuota y Items en espera olvidados.

## Qué cambia para quien opera el método

Un precheck ya no registra que avisó de un candidato mientras todavía decide si hay trabajo: esa marca se guarda solo cuando la corrida confirma que lo procesó, de modo que una segunda consulta en la misma corrida devuelve el mismo resultado. Si al revisar varias fuentes una de ellas no se puede leer, el precheck devuelve `0` e indica cuál, en lugar de saltarla. El estado que usa para no repetir avisos descarta lo que ya no existe.

El brief de cierre o medición copia exactamente el criterio de cierre del Item, sin añadir requisitos de otras áreas; lo ajeno se lista aparte como no bloqueante. Las descripciones de PR y los comentarios se publican desde un fichero, con el destino indicado, con respaldo previo y releyendo el resultado. Antes de pedir revisión se comprueban la identidad del último commit, que no haya tráileres prohibidos y el texto del cuerpo. Tras actualizar una CLI o un gestor de paquetes se comprueba la versión y la ruta efectiva en una shell nueva, y se reinician los procesos persistentes que conserven el `PATH` anterior.

En el ciclo diario, una corrida en `dispatched` sin salida tras más del doble de lo esperado (o 2 horas en un respaldo) se verifica como anomalía, un error de cuota `429` se anota en el diagnóstico de capacidad y se listan los Items en `waiting` sin enlace activo o ya vencidos. Los comandos que necesitan el runtime del orquestador se piden con ejecución autorizada cuando el sandbox los bloquea, y no se intenta rodear el sandbox.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, la convención de las notas de versión y la línea canónica del veredicto quedan intactas. Los límites de autonomía son los mismos, el contrato binario de prechecks (`0` o `1`) sigue vigente y las comprobaciones de `check_kaizen.py` se comportan igual.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sin cambios en el script. En las próximas 3 entregas, revisa que ninguna re-consulta de un precheck cambie su resultado, que ninguna descripción de PR quede vacía o truncada y que ningún `dispatched` sin salida ni `waiting` vencido pase sin verificarse.
