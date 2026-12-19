# kaizen-org v0.5.13 · 2026-12-18

## Resumen

Esta versión fija el contrato de los prechecks de automatizaciones, añade una comprobación previa de los workflows de CI y hace que las escalaciones al Owner y los Items en espera lleguen completos y con recordatorio de respaldo.

## Qué cambia para quien opera el método

Un precheck solo devuelve `0` o `1`. `0` significa que hay trabajo o que ocurrió un fallo que debe reportarse en el turno; `1` significa que se confirmó que no hay trabajo. Cualquier otro código hace que el orquestador omita el turno sin avisar. Fuera de una sesión de bot, el precheck consulta cada bot por su nombre y se prueba en un entorno limpio antes de activarse.

`python3 scripts/check_kaizen.py --check-workflow <ruta>` revisa que un workflow de CI conserve su disparador y al menos un job con `runs-on:` o `uses:`, para detectar archivos truncados que dejarían un repositorio sin compuerta de CI. En cualquier repositorio con identidad institucional se prefiere el fast-forward verificado frente al `squash` o `merge` de plataforma que reescribe el committer con un correo personal. Al remediar una credencial expuesta, se barre todo el repositorio y se clasifican los hallazgos sin imprimir valores antes de abrir el PR.

Cada petición `Needs you` llega en un solo turno, con las capturas o artefactos adjuntos y con atajos, textos y ventanas destino comprobados contra el entorno real. Tras un cambio manual confirmado por el Owner se verifica su efecto antes de cerrar el Item. Un Item en `waiting` por coordinación entre bots o por el cierre de otro Item enlaza siempre un recordatorio de respaldo, no solo un aviso informal.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, la convención de las notas de versión y la línea canónica del veredicto quedan intactas. Los límites de autonomía son los mismos y las comprobaciones por defecto de `check_kaizen.py` se comportan igual.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py --test` pasa con 106 de 106 comprobaciones, que incluyen casos positivos y negativos de `--check-workflow`. En las próximas 3 entregas, revisa que ningún precheck devuelva códigos distintos de `0` y `1`, que ningún workflow sin disparador o sin job válido se fusione y que cada `Needs you` y cada `waiting` por dependencia cumplan las reglas nuevas.
