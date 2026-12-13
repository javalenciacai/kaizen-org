# Changelog

Registro de versiones del Manual Corporativo de `kaizen-org`. El detalle de cada decisión vive en [decisiones/INDICE.md](decisiones/INDICE.md).

## Sin publicar

- Por decision del Owner del 2026-12-13, la [Capa 4](MEMORIA-Y-CONTEXTO.md) reserva la memoria del bot para reglas, aprendizajes y punteros. El perfil propuesto de Kaizen y su tarjeta consultan las fricciones en los Items.

## v0.5.0 · 2026-12-10 · Vía Directa ([ADR 0005](decisiones/0005-via-directa-v05.md))

### Añadido
- **Vía Directa** para `BAJO` y `MEDIO`: el bot que recibe el encargo (incluido `bot:Director General`) lanza directamente un worker `claude`/`codex` en un worktree `new-child` con `--item`; el worker es dueño del PR hasta dejarlo listo. Sin traspaso a Subdirección.
- **SLA de traspaso** (§7 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)): acuse ≤2 h hábiles, espera/recordatorio de Orca, reintento a otro bot/harness o escalamiento al Owner y detección de errores de cuota del harness receptor.
- **Worktree obligatorio** y **política de harness** (§8): `claude`/`codex` preferidos; `antigravity` no como autor y juez de la misma entrega.
- Métricas de **lead time por entrega** (inicio → PR listo) y **tiempo de acuse** en [KAIZEN.md](KAIZEN.md) (7 métricas, ahora también para `BAJO`).
- Perfil propuesto de `bot:Subdirector 2` y perfiles propuestos actualizados de Director General y Subdirector 1 en `perfiles-propuestos/` (pendientes de aprobación del Owner, Bloque C).

### Cambiado
- **Validación ciega independiente solo para `ALTO`/`MUY ALTO`**; en `BAJO`/`MEDIO`, checks deterministas + una revisión automática de otra familia de modelo con Línea Canónica simplificada.
- **Subdirecciones solo para iniciativas largas, multi-repo o multi-fase.**
- [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) v0.5: el Director General puede lanzar workers de código `BAJO`/`MEDIO` y autoriza su merge; no se amplía ningún permiso del Bloque C.
- La *Vía Ligera* de `v0.4.0` pasa a llamarse *Vía Directa*.

### Sin cambios
- [CONSTITUCION.md](CONSTITUCION.md), los `SOUL.md` reales, la Vía Completa, los cuatro niveles de riesgo y sus criterios (solo cambian la validación mínima y la autorización de `BAJO`/`MEDIO`), la Línea Canónica y la caducidad del `GO`.

## v0.4.0 · 2026-12-02 · Simplificación híbrida del carril `MEDIO` ([ADR 0004](decisiones/0004-simplificacion-hibrida-v04.md))

- Vía Ligera `MEDIO` en 4 pasos, responsable único por conjunto de archivos, tope de 3 rondas, plantillas operativas y verificación de evidencia ([scripts/check_evidencia.py](scripts/check_evidencia.py), rechazo de BOM en [scripts/check_kaizen.py](scripts/check_kaizen.py)).

## Anteriores

- `v0.3.0` y anteriores: ver [ADR 0001](decisiones/0001-fundacion-kaizen-org.md), [ADR 0002](decisiones/0002-activacion-perfiles-bloque-b-y-fase2.md) y [ADR 0003](decisiones/0003-ejecucion-fase2-especialistas-y-reglas-orca.md).
