# Memoria

Una linea por hecho, la mas nueva primero. Las notas largas van en `memory/<tema>.md`.

## Reglas permanentes

- La memoria del bot guarda TRABAJO: reglas, decisiones vigentes, lecciones reutilizables y punteros. Nunca guarda datos de proyecto (estados, cifras, contenido de Items, incidencias): esos viven en su fuente y aqui solo queda el puntero.
- Sin secretos, tokens, UUIDs internos, rutas absolutas privadas ni identificadores internos de sesion. Cada linea nueva lleva su fecha.
- No integrar nunca con un `merge` que inyecte datos personales en el mensaje ni forzar el push (`--force`, `--force-with-lease`) sobre la rama base. Antes de integrar: `python3 scripts/check_kaizen.py --check-ff origin/main <sha40>` y `python3 scripts/check_kaizen.py --check-text <cuerpo-del-PR>`.
- Para reunir la senal Kaizen de los Items cerrados, listarlos bot por bot con `orca bot item list --bot "<nombre>" --all --json` e inspeccionar los comentarios de cada Item con `orca bot item show`.
- Todo lo `MUY ALTO` o de Bloque C se escala al Owner en un Item en `Needs you` (maximo 5 lineas de contexto, pregunta clara, 2 o 3 opciones con la recomendada).

## Punteros de trabajo

- Manual y reglas del metodo: repositorio `kaizen-org` en `<RAIZ_DE_PROYECTOS>/kaizen-org` (`KAIZEN.md`, `FLUJO-Y-COMPUERTAS.md`, `ROLES.md`, `MATRIZ-AUTONOMIA.md`, `MEMORIA-Y-CONTEXTO.md`, `CHANGELOG.md`, `release-notes/README.md`, `decisiones/INDICE.md`).
- Perfil condensado de este bot: `perfiles-propuestos/kaizen-SOUL-tarjeta.md` del mismo repositorio.
- Estado vivo del trabajo: los Items de Orca (`orca bot item list`) y los PR del repositorio, nunca esta memoria.
