# kaizen-org v0.5.20 · 2026-12-26

## Resumen

Esta versión limita el trabajo en curso en forma de PR: hay a lo sumo un PR abierto por repositorio. Cada integración mueve la base y obliga a rebasar y reconfirmar los demás con la cuota escasa de los revisores, y los hallazgos convertidos en PR nuevos alargan la cola en lugar de cerrarse en su PR de origen.

## Qué cambia para quien opera el método

No se abre otro PR en el repositorio hasta que el abierto se integre o se descarte. Cuentan borradores, PR encadenados, reabiertos y los abiertos por workers, y con varios coordinadores uno solo lleva la cuenta y autoriza cada apertura. Un repositorio que ya tiene varios PR abiertos no abre ninguno hasta terminarlos todos. Una consulta fallida a GitHub, o que llegue a su límite de resultados, no autoriza abrir.

La única excepción es un fallo grave y vigente de dinero, de acceso o de pérdida de datos, y solo para el PR que lo contiene o lo corrige; se declara en el Item antes de abrirlo. Una urgencia de plazo no es excepción.

Los hallazgos de revisión se corrigen en el mismo PR. La integración en lote queda para los repositorios con varios PR ya abiertos y para la excepción: PR encadenados, y se integra de una vez la punta con CI en verde en ese SHA, `GO` de cada PR sobre su tramo y `GO` de un revisor sobre la punta exacta; si la base se mueve, se detiene y se revalida. Integrar un PR suelto antes que el resto exige CI y `GO` en su propio SHA.

Se mide por repositorio el máximo y la media de PR abiertos y el tiempo de apertura a integración, como lectura que extiende el *lead time* (siguen 7 métricas). `python3 scripts/check_kaizen.py --check-wip <abiertos> [--excepcion]` sale con 0 solo con 0 abiertos o con la excepción declarada; las cifras las aporta quien lo ejecuta y `--excepcion` no se verifica.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, los perfiles, las 4 condiciones del merge seguro y la caducidad del `GO` quedan intactos. El balance de coordinación paralela sigue vigente. El plugin y el catálogo no cambian.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sobre el commit de esta versión. En las próximas 3 entregas, revisa los criterios del punto 40 de `KAIZEN.md`.
