# ADR 0005: Vía Directa para `BAJO` y `MEDIO`, SLA de traspaso y worktree obligatorio (`v0.5.0`)

- **ID:** 0005
- **Fecha:** 2026-12-10
- **Estado:** Aceptada
- **Autores / Promotores:** Owner (aprobación del encargo, riesgo `MEDIO`, `2026-12-10`) · `bot:Director General`

---

## 1. Contexto

El proceso de desarrollo es lento. Un cambio `MEDIO` recorría Owner → Director General → Subdirector → worker autor → validador ciego → Subdirector → Director → Owner, con traspasos asíncronos **sin plazo**. Tres evidencias:

1. **Un handoff quedó 15 días sin atender** en el piloto de la Fase 3: el bot receptor agotó la cuota de su modelo y nadie lo detectó. No había acuse, plazo ni recordatorio.
2. **Se usan poco los worktrees con workers:** algunos repositorios se editan directamente sobre la rama principal del checkout, lo que anula el aislamiento que sostiene la regla *«quien produce no valida»*.
3. **Los jueces ciegos independientes pesan igual en un cambio `BAJO` que en uno `ALTO`:** la ADR [0004](0004-simplificacion-hibrida-v04.md) podó la ceremonia del carril `MEDIO`, pero conservó el tramo de coordinación por Subdirección y el despacho de un juez dedicado para todo cambio.

Este ADR se ejecuta en el carril `MEDIO` (1 repositorio, sin cambios destructivos) y consolida el release `v0.5.0` del Manual Corporativo.

---

## 2. Decisión

1. **Vía Directa para `BAJO` y `MEDIO`.** El bot que recibe el encargo —`bot:Director General` incluido— clasifica el riesgo, crea el Item, redacta el `brief` y **lanza directamente un worker `claude` o `codex`** en un worktree `new-child` con `--item`, sin traspaso a Subdirección. El worker es **dueño del PR** hasta dejarlo listo (checks verdes sobre el `head`, revisiones atendidas) y nunca lo integra: integra el coordinador con `--match-head-commit <sha40>`. Aplica a 1 repositorio, sin cambios destructivos ni contratos externos; ante duda o riesgo `ALTO`, sube a Vía Completa.

2. **Validación ciega independiente solo para `ALTO` y `MUY ALTO`.** En `BAJO`/`MEDIO` la compuerta es la verificación determinista (CI, `check_kaizen.py`, `check_evidencia.py`) más **una revisión automática de otra familia de modelo**. Se conserva la **Línea Canónica simplificada**: línea 1 canónica, línea 2 `cierra:` y caducidad del `GO` intactas; el cuerpo se reduce a hallazgos materiales y hasta 3 recomendaciones. Autor ≠ revisor, siempre.

3. **Subdirecciones solo para iniciativas largas, multi-repo o multi-fase** (y encargos `ALTO`/`MUY ALTO`), no para cambios individuales.

4. **SLA de traspaso.** Todo handoff y todo despacho exige acuse en **≤2 horas hábiles**. Quien delega deja el Item en `waiting` con recordatorio nativo de Orca; sin acuse hay **un reintento** a otro bot o harness y, si tampoco se acusa, escalamiento al Owner. Los errores de cuota del harness receptor se detectan por señales estructuradas de Orca y cuentan como «sin acuse» inmediato.

5. **Worktree obligatorio.** Todo cambio de código se hace en un worktree aislado; queda prohibido trabajar sobre la rama principal del checkout.

6. **Harness.** Se prefiere `claude` o `codex` para workers; `antigravity` no se usa simultáneamente como harness de autores y de jueces (cuota compartida).

7. **Métricas.** Se añade el **lead time por entrega (inicio → PR listo)**, la latencia de arranque y los acuses fuera de SLA (Paso 2.c de [../KAIZEN.md](../KAIZEN.md)).

---

## 3. Consecuencias

**Qué se poda (`BAJO`/`MEDIO`):**

- El traspaso Dirección → Subdirección y el regreso de la validación por la misma cadena: el receptor del encargo lo coordina de punta a punta.
- El despacho de un juez ciego dedicado: lo sustituye una revisión automática de otra familia de modelo adjunta al PR.
- La espera silenciosa: ningún traspaso queda sin acuse, plazo ni recordatorio.

**Qué cambia en el manual:** [../FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md) (tabla de riesgo, carriles, §7 SLA, §8 worktree y harness), [../ROLES.md](../ROLES.md), [../MATRIZ-AUTONOMIA.md](../MATRIZ-AUTONOMIA.md) (fila (A) de Vía Directa para `bot:Director General` y ejecutores de `BAJO`/`MEDIO`), [../KAIZEN.md](../KAIZEN.md), plantillas `brief`, `veredicto`, `relevo` y `acta-entrega`, y los perfiles propuestos de `bot:Director General`, `bot:Subdirector 1` y `bot:Subdirector 2` en [../perfiles-propuestos/](../perfiles-propuestos/).

**Qué no cambia (intacto por decisión):** la Línea Canónica y la caducidad del `GO`, la frontera de seguridad y la higiene `UTF-8`/`LF`, los Items con `done-means`, la micro-retrospectiva Kaizen, el Bloque C completo de la matriz, la validación ciega y la tabla de riesgo de `ALTO`/`MUY ALTO`, y el tope de 3 rondas con relevo y arbitraje acotado.

**Riesgos asumidos:**

- Una revisión automática es menos exigente que un juez ciego dedicado. Se mitiga con *otra familia de modelo*, los checks deterministas reproducibles, la caducidad del `GO` y el tope de 3 rondas. Un `NO-GO` material o un riesgo dudoso sube el nivel.
- Un `BAJO`/`MEDIO` mal clasificado esquivaría la validación ciega. Se mitiga con la regla «ante duda, se sube el nivel» y con la promoción inmediata si el cambio resulta multi-repo o `ALTO`.

---

## 4. Límites y puntos que requieren aprobación del Owner (Bloque C)

- **`CONSTITUCION.md`:** se modifican de forma mínima la regla 1 (revisión por riesgo en lugar de «validación ciega» universal) y la regla 5 (worktree obligatorio y SLA de acuse). La matriz clasifica la modificación de la Constitución con impacto de gobernanza como Bloque C: la aprobación del encargo de `v0.5.0` por el Owner cubre este ADR, y la integración del PR debe confirmarla expresamente.
- **`SOUL.md` reales:** este ADR **no** edita `<ORCA_HOME>/bots/<bot>/SOUL.md`. Entrega el texto listo para aplicar en [../perfiles-propuestos/director-general-SOUL.md](../perfiles-propuestos/director-general-SOUL.md), [../perfiles-propuestos/subdirector-1-SOUL.md](../perfiles-propuestos/subdirector-1-SOUL.md) y [../perfiles-propuestos/subdirector-2-SOUL.md](../perfiles-propuestos/subdirector-2-SOUL.md); aplicarlos exige aprobación explícita del Owner. El perfil de `bot:Subdirector 2` no existía en el repositorio y se redacta aquí con el mismo patrón que el de `bot:Subdirector 1`; su dominio concreto lo confirma el Owner.
- **Un cambio `ALTO` de 1 repositorio** sigue yendo a Subdirección (Vía Completa). Extender la Vía Directa a `ALTO` exigiría un ADR nuevo.
- **No hay publicación en este encargo:** el PR no se integra; el merge lo autoriza `bot:Director General`.

---

## 5. Cómo se mide

- **Verificación determinista inmediata:** `python3 scripts/check_kaizen.py`, `python3 scripts/check_kaizen.py --test` y `python3 scripts/check_evidencia.py --test`.
- **Métricas de proceso:** las 5 métricas base del Paso 2.b y las 3 del Paso 2.c de [../KAIZEN.md](../KAIZEN.md) (lead time inicio → PR listo, latencia de arranque y acuses fuera de SLA).
- **Criterio de verificación:** en las **próximas 3 entregas** `BAJO`/`MEDIO` se registran y comparan; el primer ciclo establece la línea base (no hay histórica de lead time).
- **Convergencia:** si el lead time no baja, o reaparece un traspaso sin acuse, o la revisión cruzada deja pasar un defecto material que la validación ciega habría detectado, la regla se revierte o ajusta en un nuevo ADR en lugar de quedar como norma asumida.
