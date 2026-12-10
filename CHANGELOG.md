# Changelog

Historial de versiones del Manual Corporativo de `kaizen-org`. Cada versión enlaza el ADR que la decidió.

## v0.5.0 · 2026-12-10 · [ADR 0005](decisiones/0005-via-directa-v05.md)

- **Vía Directa (`BAJO`/`MEDIO`):** el bot receptor del encargo, `bot:Director General` incluido, lanza directamente un worker `claude` o `codex` en un worktree `new-child` con `--item`; el worker es dueño del PR hasta dejarlo listo. Sin traspaso a Subdirección.
- **Validación ciega independiente solo para `ALTO`/`MUY ALTO`.** En `BAJO`/`MEDIO`: verificación determinista + una revisión automática de otra familia de modelo, con Línea Canónica simplificada.
- **Subdirecciones solo para iniciativas largas, multi-repo o multi-fase.**
- **SLA de traspaso:** acuse en ≤2 horas hábiles, espera y recordatorio en Orca, reintento a otro bot/harness y escalamiento al Owner; los errores de cuota del harness receptor cuentan como «sin acuse».
- **Worktree obligatorio** y prohibición de trabajar sobre la rama principal del checkout; preferencia por `claude`/`codex` y prohibición de usar `antigravity` a la vez para autores y jueces.
- **Métricas:** lead time por entrega (inicio → PR listo), latencia de arranque y acuses fuera de SLA (Paso 2.c de `KAIZEN.md`).
- **Matriz de Autonomía v0.4:** fila (A) de Vía Directa para `bot:Director General`; ejecutores de integración `BAJO`/`MEDIO` ampliados al Director General.
- **Perfiles propuestos** de Director General, Subdirector 1 y Subdirector 2 (nuevo) listos para aplicar tras aprobación del Owner.

## v0.4.0 · 2026-12-02 · [ADR 0004](decisiones/0004-simplificacion-hibrida-v04.md)

- Simplificación híbrida del carril `MEDIO` (4 pasos), responsable único por conjunto de archivos, tope de 3 rondas, `scripts/check_evidencia.py` y rechazo de BOM en `check_kaizen.py`.

## v0.3.0 · 2026-11-25 · [ADR 0003](decisiones/0003-ejecucion-fase2-especialistas-y-reglas-orca.md)

- Ejecución de Fase 2: especialistas activados bajo Bloque C, reglas de Orca (salas grupales, workers remotos), política `.atl/` y endurecimiento de `check_kaizen.py`.

## v0.2.0 · 2026-11-25 · [ADR 0002](decisiones/0002-activacion-perfiles-bloque-b-y-fase2.md)

- Ratificación de perfiles directivos, Bloque B activo, publicación pública y `scripts/check_kaizen.py`.

## v0.1.0 · 2026-11-24 · [ADR 0001](decisiones/0001-fundacion-kaizen-org.md)

- Fundación de `kaizen-org` sobre Orca nativo.
