# kaizen-org v0.5.19 · 2026-12-25

## Resumen

Esta versión cierra tres huecos de operación: las esperas que se apilan cuando una familia agota su cuota, los terminales de revisión que sobreviven a su veredicto, y la saturación de un coordinador mientras otro permanece ocioso.

## Qué cambia para quien opera el método

Cuando una familia o proveedor agota su cuota y se conoce la marca temporal de recuperación, el coordinador registra una única ventana de enfriamiento compartida (`cooldown_until`) antes de despachar nuevos turnos o de apilar esperas individuales. Los encargos no bloqueantes se agrupan para reanudarse juntos al abrirse la ventana y las automatizaciones diarias críticas se escalonan fuera de la franja pico. El acta de relevo recoge ahora ese estado. Con pocos runners propios y una cola de al menos 3 veces su número, se pausan los `rebase` y relanzamientos masivos, se prioriza el PR desbloqueador y los cambios solo de documentación o metadatos corren únicamente pruebas unitarias o reutilizan la ejecución completa previa del mismo árbol.

Todo worktree de revisión o de juez cierra su shell o PTY en el mismo acto de emitir el veredicto final. La auditoría diaria cuenta aparte los PTYs vivos sin agente, y tras retirar clones o worktrees temporales se ejecuta `git worktree prune` y se comprueba `git worktree list`, además de que no queden instaladores temporales de versiones sustituidas. El brief de revisión incluye esa línea de verificación.

Cuando un coordinador acumula carga alta simultánea (por ejemplo, 10 o más worktrees activos) y una Subdirección par está ociosa con cuota, los frentes nuevos se delegan a esa Subdirección. Un worker que recibe un aviso de mensaje con la cola vacía lo registra en una línea y termina sin reintentos. Al integrarse la entrega principal de un Item con un seguimiento menor o diferido, se cierra el Item o se separa el seguimiento para evitar falsos `in_progress`.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, los perfiles y el contrato binario de prechecks (`0` o `1`) quedan intactos. Los puntos 8, 11 y 15 del §7 de `FLUJO-Y-COMPUERTAS.md` siguen vigentes: el punto 17 solo añade la ventana compartida que les faltaba. La delegación entre Subdirecciones no amplía ninguna autoridad. El plugin y el catálogo no cambian.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan; la comprobación de coherencia de versión existente cubre el historial, el `README.md` y esta nota. En las próximas 3 entregas, revisa que no haya esperas individuales apiladas sobre una familia con recuperación conocida, que ningún rebase masivo se lance con la cola de CI saturada, que ningún PTY de revisión o juez siga vivo tras su veredicto, que no queden registros de worktree huérfanos hacia directorios temporales y que ningún Item siga en `in_progress` con su entrega principal ya integrada.
