# kaizen-org v0.5.5 · 2026-12-16

## Resumen

La versión v0.5.5 del 16 de diciembre de 2026 convierte en regla, con su motivo, lo que hay que hacer antes de empujar a un repositorio con frontera pública declarada. Nace de dos incidentes medidos al retirar un correo personal del historial público.

## Qué cambia para quien opera el método

- Antes de empujar, refresca el clon con `git fetch --prune --tags` y comprueba que la base es ancestro del head con `python3 scripts/check_kaizen.py --check-ff <base> <head>`. Si falla con `[ff:not_ancestor]`, no empujes desde ese clon: rebasa sobre la base vigente y revalida.
- Para afirmar que no hay correos personales publicados, no basta con mirar la rama principal. Ejecuta `python3 scripts/check_kaizen.py --check-refs` en el clon recién refrescado: barre autores, committers y taggers en las ramas locales, las ramas remotas y los tags.
- Los taggers cuentan: una etiqueta firmada con identidad personal publica el correo aunque los commits no lo traigan.
- Motivo medido: un clon canónico estaba 40 commits atrasado y un clon viejo puede reponer el correo con un `--force`. Tras reescribir, `main` estaba limpio, pero quedaban dos ramas remotas fuera de la historia reescrita y un tag con tagger personal.

## Qué NO cambia

Sigue prohibido `--force` y `--force-with-lease` sobre la rama base, y la integración por fast-forward sigue siendo la única vía. El verificador mantiene su comportamiento por defecto y los permisos del Bloque C no varían.

## Verificación y seguimiento

Se comprobaron el manual, las pruebas en memoria, `--check-refs`, el avance lineal con `--check-ff` y el texto del PR con `--check-text`. En las próximas tres entregas, verificar que cada publicación al repositorio público va precedida del refresco y del barrido de ramas y tags.
