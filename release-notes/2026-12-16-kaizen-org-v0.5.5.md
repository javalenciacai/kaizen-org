# kaizen-org v0.5.5 · 2026-12-16

## Resumen

La versión v0.5.5 del 16 de diciembre de 2026 convierte en regla, con su motivo, lo que hay que hacer antes de empujar a un repositorio con frontera pública declarada. Nace de tres incidentes medidos: clones viejos tras retirar un correo personal del historial público, una afirmación insuficiente («no hay correo en el `main`») y un refresco a medias de un clon.

## Qué cambia para quien opera el método

- Antes de empujar, refresca el clon: `git fetch --prune --tags` actualiza las referencias, pero no el checkout, así que actualiza también el checkout a la base vigente (por ejemplo `git checkout <base> && git pull --ff-only`). Después comprueba que la base es ancestro del head con `python3 scripts/check_kaizen.py --check-ff <base> <head> --repo <ruta-del-repo>`. Si falla con `[ff:not_ancestor]`, no empujes desde ese clon: rebasa sobre la base vigente y revalida.
- Para afirmar que no hay correos personales publicados, no basta con mirar la rama principal. Ejecuta `python3 scripts/check_kaizen.py --check-refs --repo <ruta-del-repo>` en el clon recién refrescado: barre autores, committers y taggers en las ramas locales, las ramas remotas y los tags.
- Los taggers cuentan: una etiqueta firmada con identidad personal publica el correo aunque los commits no lo traigan.
- La opción nueva `--repo <ruta>` apunta la herramienta al repositorio que quieres comprobar. Sin ella, la herramienta comprueba el repositorio que contiene el script, no el directorio desde el que la lanzas.
- Motivo medido: un clon canónico estaba 40 commits atrasado. Un push normal a una rama nueva desde un clon viejo deja de nuevo alcanzable el commit con la identidad personal, sin `--force`. Tras reescribir, `main` estaba limpio, pero quedaban dos ramas remotas fuera de la historia reescrita y un tag con tagger personal. Un clon con las referencias al día pero el checkout un commit atrasado tampoco tenía `--check-refs`.
- Corrección de esta versión: una redacción previa de la regla afirmaba que solo un `--force` podía reponer el correo. Era falso y se ha retirado.

## Qué NO cambia

Sigue prohibido `--force` y `--force-with-lease` sobre la rama base, y la integración por fast-forward sigue siendo la única vía. El verificador mantiene su comportamiento por defecto (`--repo` es opcional y solo actúa con `--check-refs` o `--check-ff`; las combinaciones de modos incompatibles se rechazan con un error) y los permisos del Bloque C no varían.

## Verificación y seguimiento

Se comprobaron el manual, las pruebas en memoria, `--check-refs`, el avance lineal con `--check-ff` y el texto del PR con `--check-text`. En las próximas tres entregas, verificar que cada publicación al repositorio público va precedida del refresco y del barrido de ramas y tags.
