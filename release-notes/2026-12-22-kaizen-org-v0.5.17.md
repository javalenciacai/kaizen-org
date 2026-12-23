# kaizen-org v0.5.17 · 2026-12-22

## Resumen

Esta versión corta los bucles de validación que repiten la misma clase de defecto, evita que una automatización gaste un turno de modelo para descubrir que su entorno remoto no responde y exige evidencia de integración real y alineación de runtime en las migraciones mayores de dependencias.

## Qué cambia para quien opera el método

Cualquier encargo en Vía Directa que requiere una migración mayor de dependencias con adaptación de código, que cambia la configuración de runtime entre varios destinos de despliegue o que acumula dos o más rondas `NO-GO` se promueve a `ALTO` con coordinación de Subdirección. Si dos rondas consecutivas fallan por la misma clase de defecto (por ejemplo, parches sucesivos de patrones sobre una entrada no acotada), la siguiente corrección debe eliminar esa clase con un contrato exacto, un cálculo directo o una lista blanca exacta antes de pedir otra ronda. Agotada la ronda 3, la escalación por `Needs you` ya no ofrece una cuarta ronda como opción recomendada: propone el arbitraje acotado (un tercer validador independiente o Subdirección) o el aplazamiento explícito.

Toda automatización que depende de un entorno remoto emparejado incorpora a su precheck una comprobación barata de conectividad. El precheck respeta el contrato binario: si no hay trabajo pendiente termina con `exit 1`, esté o no accesible el host; si hay trabajo que requiere el host y este se confirma inaccesible, deja constancia de la espera o el bloqueo sin arrancar un turno de modelo y termina con `exit 1`, salvo que el bloqueo persista y deba escalarse, caso en que termina con `exit 0`; si hay trabajo y el host es alcanzable, o no se pudo determinar, termina con `exit 0`. El diagnóstico diario distingue las rachas de `skipped_precheck` de los vigías de salud sanos (coste casi nulo, sin modelo) de las automatizaciones realmente inactivas o rotas, y al evaluar un PR separa los checks informativos o avisos de facturación que quedan en `PENDING` de las compuertas de CI bloqueantes. El diagnóstico de recursos suma el volumen de sesiones y de scratch dentro del directorio de estado del orquestador.

El brief incluye, cuando el encargo trae un salto mayor de dependencias o un cambio de versión de runtime, un smoke de integración real (los unitarios con mocks no bastan para detectar APIs eliminadas) y una matriz de alineación de runtime en CI, contenedor o buildpack, descriptor del PaaS, `engines`, archivo de versión y tipos. El `done-means` recuerda derivar el tiempo de ciclo reportado de los timestamps reales del Item, de su creación a su cierre.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, los perfiles y la línea canónica del veredicto quedan intactos. No se crean roles nuevos, el tope de 3 rondas y el contrato binario de prechecks (`0` o `1`) siguen vigentes y `scripts/check_kaizen.py` se comporta igual.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sin cambios en el script. En las próximas 3 entregas, revisa que ningún encargo con migración mayor o runtime multi-destino siga en Vía Directa, que ningún `Needs you` recomiende una cuarta ronda, que ninguna automatización remota inicie un turno solo para descubrir un host inaccesible, que ningún PR se bloquee por un check informativo y que todo cierre de salto mayor lleve smoke de integración real y matriz de runtime.
