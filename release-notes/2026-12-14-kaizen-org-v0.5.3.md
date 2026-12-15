# kaizen-org v0.5.3 · 2026-12-14

## Resumen

Esta versión aclara cómo evitar recursos abandonados y solicitudes repetidas de aprobación. También corrige la descripción de la auditoría y hace visible el número de comprobaciones ejecutadas.

## Qué cambia para quien opera el método

- Reutiliza el worktree por rol y encargo. Elimina tus temporales antes de entregar. Tras el cierre del PR y la entrega del worker, aplica la limpieza inmediata cuando se cumplan las cuatro salvaguardas.
- Inicia cada automatización periódica con un precheck barato. Termina si no hay trabajo y cierra siempre las sesiones y terminales.
- Usa comandos directos en sandbox con argumentos literales. Aísla cualquier excepción autorizada. Cuenta planes y revalidaciones dentro de las tres rondas y aclara el brief antes de relanzar.
- La auditoría cubre `git ls-files`, `git log -p --full-history` y `refs/tags` (taggers de tags anotados). Ejecuta `python3 scripts/check_kaizen.py --test` para consultar el conteo.

## Qué NO cambia

Se mantienen los permisos del Bloque C, la independencia entre autor y juez, las salvaguardas de limpieza y el comportamiento predeterminado del verificador.

## Verificación y seguimiento

Se verificaron la auditoría predeterminada, las 25 comprobaciones en memoria, el avance lineal con `--check-ff` y el cuerpo del PR con `--check-text`. En las próximas tres entregas, comprobar que no queden recursos elegibles para limpieza, que las corridas sin señal terminen tras el precheck y que no haya elevaciones en cadena ni cuartas rondas.
