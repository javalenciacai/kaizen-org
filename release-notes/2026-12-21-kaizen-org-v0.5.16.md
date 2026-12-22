# kaizen-org v0.5.16 · 2026-12-21

## Resumen

Esta versión evita que un fallo de cuota en una automatización de intervalo largo pase inadvertido durante semanas, vigila que el directorio temporal no crezca sin control y obliga a auditar contra la base remota vigente en lugar de un checkout atrasado.

## Qué cambia para quien opera el método

Si una automatización periódica semanal o de mayor intervalo falla por límite de uso o por `dispatch_failed`, ya no se deja saltar en silencio hasta el siguiente ciclo largo: se agenda una recuperación puntual (`--once`) o se escala en el ciclo diario o por `Needs you`. El diagnóstico de capacidad alerta cuando más del 50 % de las automatizaciones habilitadas comparten un único harness y revisa las automatizaciones con precheck que acumulan más de 7 días seguidos de `skipped_precheck`, para ajustar su frecuencia o desactivarlas. El ciclo diario audita además los recordatorios retenidos en `firedWaits` más de 24 h y comprueba que ninguna automatización con `runsIn: chat` difiera del harness efectivo del chat destino; la mitigación preferida es `runsIn: new`. El acta de relevo incorpora una casilla breve para estas comprobaciones.

El diagnóstico diario de recursos registra ahora el total de entradas del directorio temporal, su distribución por antigüedad (`<1d`, `1-7d`, `7-30d`, `>30d`) y los prefijos dominantes, y verifica en disco que no sigan existiendo los directorios de QA o los clones que se declararon eliminados. Los temporales propios se crean en un subdirectorio con prefijo propio y TTL acotado, y cualquier poda del directorio temporal compartido fuera del propio proceso exige revisión explícita, nunca un borrado masivo ciego.

En auditorías y ciclos periódicos, antes de emitir hallazgos o citar reglas vigentes, se compara el `HEAD` local con `origin/<base>` (o se lee directamente `origin/<base>:<ruta>`), para no diagnosticar sobre un checkout atrasado. Y antes de enviar automatizaciones de actualización de dependencias o workflows externos a runners auto-alojados, se verifica la compatibilidad de arquitectura (`x86_64` o `arm64`) y las etiquetas disponibles; si no son compatibles, se usan runners hospedados.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, los perfiles y la línea canónica del veredicto quedan intactos. Los límites de autonomía son los mismos, el contrato binario de prechecks (`0` o `1`) sigue vigente y las comprobaciones de `check_kaizen.py` se comportan igual.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sin cambios en el script. En las próximas 3 entregas, revisa que ninguna automatización larga con fallo de cuota quede sin recuperación puntual o escalación, que el diagnóstico de recursos incluya conteo, antigüedad y prefijos del directorio temporal, que ninguna auditoría se emita sobre un checkout atrasado y que ningún runner auto-alojado reciba trabajo sin comprobar su arquitectura.
