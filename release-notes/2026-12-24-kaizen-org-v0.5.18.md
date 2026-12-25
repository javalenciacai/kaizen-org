# kaizen-org v0.5.18 · 2026-12-24

## Resumen

Esta versión cierra tres huecos de operación: las automatizaciones que fallan antes de arrancar y no pueden avisar por sí mismas, la higiene de las automatizaciones globales y de los entornos E2E contenerizados, y los conflictos recurrentes en suites de pruebas monolíticas.

## Qué cambia para quien opera el método

Cuando una automatización falla antes de su primer turno (por ejemplo, un `dispatch_failed` por límite de uso), las alertas escritas dentro de su prompt nunca se ejecutan. Por eso el ciclo supervisor o el diario audita ahora esas corridas desde fuera, anota los fallos consecutivos (en ciclos largos la recuperación sigue activándose al primer fallo, sin esperar un segundo) y evita concentrar las automatizaciones diarias críticas en un único harness sin un plan de relevo o de escalonado. Al evaluar un PR, un check externo opaco (o tras un inicio de sesión) que declara bloqueantes sin anotaciones accesibles cuenta como compuerta no verificable y el veredicto es `NO-GO` sin exención; un check informativo de cuota o consumo en `PENDING` se documenta con su motivo y no bloquea la revisión mientras los checks funcionales estén en verde.

Las automatizaciones globales de mantenimiento corren en una carpeta neutra dedicada, no en el worktree de una rama ajena o cerrada, y cierran de forma diferida su propio terminal después de emitir su salida, sin tocar terminales ajenos. Los entornos E2E contenerizados dejan de fijar nombres de contenedor y usan nombres aislados por proyecto o por corrida. El diagnóstico de temporales mira también la tasa de crecimiento entre ciclos, no solo el tamaño total.

Se prefieren archivos de prueba modulares por área frente a anexar siempre a un único archivo, para reducir los conflictos de `rebase`. Tras resolver cualquier conflicto de `merge` o `rebase`, se ejecuta de inmediato una verificación sintáctica o un `lint` rápido antes de relanzar el CI completo, y los comandos se mantienen simples y reproducibles, compatibles con auto-approve y sandbox.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, los perfiles, los roles y el contrato binario de prechecks (`0` o `1`) quedan intactos. Los puntos 11 a 14 del §7 de `FLUJO-Y-COMPUERTAS.md` siguen vigentes: esta versión solo añade la observabilidad externa y la clase de check opaco que les faltaba. El plugin y el catálogo no cambian.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan, y el verificador comprueba ahora que la versión vigente del historial coincida con la del `README.md` y con su nota de versión. Límite conocido: esa comprobación no cubre el panel del plugin, que mantiene su propio resumen del método y se actualiza en una versión posterior del plugin. En las próximas 3 entregas, revisa que ninguna corrida `dispatch_failed` se descubra solo por la alerta de su propio prompt, que ningún PR se apruebe con un check opaco bloqueante sin detalle, que ninguna automatización global quede anclada a un worktree ajeno, que no aparezcan `container_name` fijos en E2E nuevos y que ningún conflicto resuelto llegue al CI completo sin su verificación sintáctica.
