# kaizen-org v0.5.20 · 2026-12-26

## Resumen

Esta versión limita el trabajo en curso en forma de PR: no se abre otro PR en un repositorio mientras haya uno sin terminar. Cada integración mueve la base y obliga a rebasar y reconfirmar los demás con la cuota escasa de los revisores, y los hallazgos de revisión convertidos en PR nuevos alargan la cola en lugar de cerrarse en su PR de origen.

## Qué cambia para quien opera el método

Solo se abre otro PR si todos los abiertos están ya en revisión o en CI, sin correcciones pendientes, y el total no pasa del tope `max(1, min(3, 2 × revisores con cuota))`. El tope es una hipótesis de capacidad que se ajusta con la medición. Cuentan borradores, PR encadenados y reabiertos, y con varios coordinadores en un repositorio uno solo lleva la cuenta y autoriza cada apertura. Una consulta fallida a GitHub no cuenta como cero.

La única excepción es un fallo grave y vigente de dinero, de acceso o de pérdida de datos, y solo para el PR que lo contiene o lo corrige; se declara en el Item antes de abrirlo. Una urgencia de plazo no es excepción.

Los hallazgos de revisión se corrigen en el mismo PR, y un PR de seguimiento exige que el de origen esté cerrado. La integración en lote tiene una sola forma: PR encadenados, y se integra de una vez la punta con CI en verde en ese SHA, `GO` de cada PR sobre su tramo y confirmación de un revisor sobre la punta exacta; si la base se mueve, se detiene y se revalida. Integrar un PR suelto antes que el resto exige CI y `GO` en su propio SHA.

Se mide por repositorio el máximo y la media de PR abiertos y el tiempo de apertura a integración, como lectura que extiende el *lead time* (siguen 7 métricas). `python3 scripts/check_kaizen.py --check-wip <abiertos> <revisores> [--excepcion]` comprueba el tope con cifras que aporta quien lo ejecuta; `--excepcion` solo la declara, no la verifica.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, los perfiles, las 4 condiciones del merge seguro y la caducidad del `GO` quedan intactos. El balance de coordinación paralela sigue vigente. El plugin y el catálogo no cambian.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sobre el commit de esta versión. En las próximas 3 entregas, revisa los criterios del punto 40 de `KAIZEN.md`.
