# ADR 0005: Vía Directa para `BAJO` y `MEDIO`, SLA de traspaso, worktree obligatorio y política de harness

- **ID:** 0005
- **Fecha:** 2026-12-10
- **Estado:** Aceptada (riesgo `MEDIO`, aprobada por el Owner el `2026-12-10`)
- **Autores / Promotores:** Owner · `bot:Director General`

---

## 1. Contexto

El proceso de desarrollo es lento. Cada cambio `MEDIO` recorre Owner → Director General → Subdirector → worker autor → validador ciego → Subdirector → Director → Owner, con traspasos asíncronos sin plazo. El ADR [0004](0004-simplificacion-hibrida-v04.md) podó la ceremonia del carril `MEDIO`, pero conservó al Subdirector como coordinador y un validador ciego despachado aparte.

Evidencia observada:

- Un handoff del piloto de la Fase 3 quedó **15 días muerto** porque el bot receptor agotó la cuota de su modelo y nadie lo detectó: no existía plazo de acuse ni recordatorio ni detección de cuota.
- Casi no se usan worktrees con workers; algunos repositorios se editan directamente sobre la rama principal del checkout, lo que mezcla cambios y rompe el aislamiento que la validación necesita.
- Se llegó a usar el mismo harness (`antigravity`, cuota compartida) para autores y jueces, de modo que un corte de cuota dejaba ambos roles sin servicio.

---

## 2. Decisión

1. **Vía Directa para `BAJO` y `MEDIO`.** El bot que recibe el encargo (incluido `bot:Director General`) lanza directamente un worker (`claude` o `codex`) en un worktree `new-child` del repositorio con `--item <n>`. El worker es **dueño del PR** hasta dejarlo listo (checks verdes, revisiones atendidas, sin pedidos pendientes). No hay traspaso a Subdirección. El merge lo autoriza `bot:Director General`.
2. **Validación ciega independiente solo para `ALTO` y `MUY ALTO`.** En `BAJO`/`MEDIO` se exige verificación determinista (CI, `check_kaizen.py`, `check_evidencia.py`) más **una revisión automática de otra familia de modelo** que recibe solo diff/`head` y criterios del `brief`. La Línea Canónica se conserva simplificada; la caducidad del `GO`, autor ≠ juez y el tope de 3 rondas siguen vigentes.
3. **Subdirecciones solo para iniciativas largas, multi-repo o multi-fase** (y encargos `ALTO`/`MUY ALTO`), no para cambios individuales.
4. **SLA de traspaso.** Todo handoff exige acuse en **≤2 horas hábiles**; quien delega crea una espera/recordatorio de Orca; sin acuse hay un reintento a otro bot o harness y, si falla, escalamiento por la cadena de [../ROLES.md](../ROLES.md): Subdirección → `bot:Director General` → Owner por `Needs you`. Los errores de cuota del harness receptor se detectan por señales estructuradas y equivalen a falta de acuse inmediata.
5. **Worktree obligatorio.** Todo cambio de código ocurre en un worktree aislado; queda prohibido trabajar sobre la rama principal del checkout.
6. **Política de harness.** Se prefiere `claude`/`codex` para workers; `antigravity` no se usa a la vez como harness del autor y del juez de una misma entrega (cuota compartida).
7. **Métricas.** Se añaden el *lead time* por entrega (inicio → PR listo) y el tiempo de acuse de handoff a las métricas base de [../KAIZEN.md](../KAIZEN.md) (7 en total), ahora también para `BAJO`.

Documentos alineados: [../MATRIZ-AUTONOMIA.md](../MATRIZ-AUTONOMIA.md) (v0.5), [../ROLES.md](../ROLES.md), [../FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md) (§2, §4, §7, §8), [../KAIZEN.md](../KAIZEN.md), plantillas y perfiles propuestos de Director General, Subdirector 1 y Subdirector 2 en `perfiles-propuestos/`.

---

## 3. Consecuencias

**Qué se gana:**

- Se eliminan 4 traspasos asíncronos por cambio individual y los puntos de espera sin plazo que los acompañaban.
- Un único dueño del PR de principio a fin reduce el retrabajo por pérdida de contexto entre autor, coordinador y juez.
- Los handoffs muertos dejan de ser invisibles: hay plazo, recordatorio, reintento y escalamiento.
- La rama principal del checkout deja de ser un espacio de trabajo y vuelve a ser solo destino de integraciones seguras.

**Qué se acepta (riesgo residual):**

- En `BAJO`/`MEDIO` desaparece el juez ciego despachado y dedicado; la independencia se reduce a una revisión automática de otra familia de modelo más checks deterministas. Se mitiga manteniendo las entradas ciegas del revisor, la caducidad del `GO` y el tope de 3 rondas.
- `bot:Director General` concentra la autorización del merge de `BAJO`/`MEDIO` (antes la tenía el Subdirector). Se mitiga porque solo autoriza con checks verdes y `GO` vigente sobre `sha40`, y porque no edita código.
- Si un cambio resulta tener más impacto del clasificado, se **promueve de inmediato** a `ALTO` y pasa a Vía Completa con validación ciega independiente.

**Qué no cambia:**

- Los cuatro niveles de riesgo y sus criterios de clasificación (cambian solo las columnas de validación mínima y autorización de `BAJO`/`MEDIO`), la Línea Canónica de Veredicto, la caducidad automática del `GO`, la frontera de seguridad, los Items con `done-means`, la micro-retrospectiva Kaizen y el Bloque C de [../MATRIZ-AUTONOMIA.md](../MATRIZ-AUTONOMIA.md).
- La Vía Completa para `ALTO`/`MUY ALTO`.

---

## 4. Límites

- **No se toca** [../CONSTITUCION.md](../CONSTITUCION.md): la regla 1 (validación independiente, sin auto-aprobación) y la regla 5 (workers aislados en worktree hijo) se cumplen tal cual con esta decisión; la revisión automática de otra familia, con entradas ciegas, es validación independiente. Si una revisión posterior concluyera que la regla 1 exige reformularse, sería un cambio de gobernanza del Bloque C. La regla 6 (arbitraje: Subdirección o tercer validador independiente) también se respeta: `bot:Director General` solo designa al tercer validador o deriva a Subdirección, y su autoridad queda subordinada a [../CONSTITUCION.md](../CONSTITUCION.md).
- **No se editan `SOUL.md` reales** en `<ORCA_HOME>/bots/<bot>/SOUL.md`. Los textos listos para aplicar viven en `perfiles-propuestos/` y su aplicación requiere autorización explícita del Owner (Bloque C).
- **Sin automatizar el SLA en este ADR:** el recordatorio y el reintento se ejecutan con las esperas nativas de Orca; no se introducen daemons ni esperas activas en bucle.
- **Merge:** este ADR y su PR no se integran sin la autorización de `bot:Director General`.

---

## 5. Cómo se mide

- **Lead time por entrega** (inicio → PR listo) y **tiempo de acuse de handoff**, junto con las 5 métricas base, en las **próximas 3 entregas** `BAJO`/`MEDIO` por Vía Directa ([../KAIZEN.md](../KAIZEN.md), Paso 2.b). Esas 3 entregas establecen la línea base de `v0.5.0`; no existe baseline histórico de lead time.
- **Criterios de éxito:** cero handoffs sin acuse vencido sin reintento o escalamiento; ningún cambio de código commiteado sobre la rama principal de un checkout; ninguna entrega con `antigravity` como autor y juez a la vez.
- **Convergencia:** si en esas 3 entregas el lead time no baja o aparecen defectos que la revisión automática no detectó y la validación ciega sí habría detectado, se ajusta o revierte con un nuevo ADR, en lugar de dejar esta decisión como norma asumida.
