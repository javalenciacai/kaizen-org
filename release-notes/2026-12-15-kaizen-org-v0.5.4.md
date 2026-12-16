# kaizen-org v0.5.4 · 2026-12-15

## Resumen

La versión v0.5.4 del 15 de diciembre de 2026 reduce las interrupciones por cuota compartida, los recursos olvidados al cerrar y el riesgo de integrar cambios sobre una base distinta de la revisada.

## Qué cambia para quien opera el método

- Reserva cuotas independientes para iniciativas largas. Si cambias de harness, abre otra conversación con `--chat new`. Las existentes conservan el anterior.
- Al detener o relevar una ejecución, actualiza el Item. Antes de cerrarlo, comprueba la limpieza en el acta y el veredicto y confirma que los procesos terminaron. Puedes retirar de inmediato los worktrees de lectura sin commits propios que cumplan las demás salvaguardas.
- Registra la base junto al cambio revisado. Si avanza, repite la revisión independiente y la CI sobre el árbol combinado. Antes de empujar, actualiza las referencias y comprueba la ascendencia de la base local. Para auditar identidades, ejecuta `python3 scripts/check_kaizen.py --check-refs` en un clon completo actualizado.

## Qué NO cambia

Siguen vigentes el Bloque C, la independencia del juez y las cuatro salvaguardas de limpieza. El verificador mantiene su comportamiento por defecto.

## Verificación y seguimiento

Se comprobaron el manual, las pruebas en memoria, las referencias del remoto, el avance lineal y el texto del PR. En las próximas tres entregas, verificar el harness de cada relevo, la ausencia de recursos pendientes y la vigencia de la aprobación y de la CI al integrar. Repetir la auditoría de identidades en cada publicación.
