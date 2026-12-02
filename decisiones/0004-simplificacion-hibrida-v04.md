# ADR 0004: Simplificación híbrida del carril `MEDIO` (Opción B) y verificación de la evidencia realmente probada

- **ID:** 0004
- **Fecha:** 2026-12-02
- **Estado:** Aceptada
- **Autores / Promotores:** Owner (Opción B, Item 13, evento `e135`) · `bot:Director General` · `bot:Subdirector 2`

---

## 1. Contexto

El Owner aprobó la **Opción B (híbrido)** en el Item 13 (evento `e135`, `2026-12-02`): `kaizen-org` **no** migra a `peqa-ai/peqa-workflows`, pero adopta **5 prácticas** de ese repositorio para simplificar el carril `MEDIO` y podar la ceremonia rutinaria de los encargos `MEDIO`.

La auditoría de `peqa-ai/peqa-workflows` fechada el `2026-11-27` (informe `peqa-evaluacion-2026-11-27.md`, en el repositorio del coordinador) mostró que nuestro flujo de 5 pasos con 4 plantillas y la rutina Owner → DG → clasificación → handoff → Subdirección aporta poco en un encargo `MEDIO` acotado, mientras que la validación ciega, la Línea Canónica, los Items con `done-means`, la gobernanza por Bloques y la auditoría de frontera aportan mucho y se conservan intactas.

Este ADR se ejecuta en el carril `MEDIO` (1 repositorio, sin cambios destructivos) y consolida el release `v0.4.0` del Manual Corporativo.

---

## 2. Decisión: las 5 prácticas adoptadas

1. **Brief corto con decisiones ya resueltas.** En el carril `MEDIO` el Item lo crea directamente quien coordina (el Subdirector responsable), sin la rutina Owner → DG → clasificación → handoff → Subdirección. El brief llega con las decisiones materiales ya tomadas y las preguntas agrupadas (máximo 3 grupos) en una plantilla operativa de ≤ 45 líneas.

2. **Responsable único por conjunto de archivos, separando autor y juez.** Cada conjunto de archivos tiene un único responsable durante todo el ciclo. Los hallazgos menores los corrige directamente ese responsable, sin rebote al autor, **manteniendo autor ≠ juez**: el juez sigue siendo un agente distinto e independiente, y su `GO` se emite sobre el `head` exacto resultante.

3. **Informe de mínimos con 3 recomendaciones.** El veredicto se reduce a una tabla compacta criterio → evidencia (`ruta:línea@sha`), los hallazgos materiales que incumben y **hasta 3 recomendaciones accionables**, más el riesgo residual y la nota de caducidad. Se elimina la prosa de proceso.

4. **Tope de 3 rondas de validación con relevo.** Al agotar la tercera ronda sin `GO`, el entregable queda en `NO-GO` por agotamiento y pasa a arbitraje acotado (§5 de [../FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md)): no se reemite indefinidamente. Si la familia que emitió el `NO-GO` se queda sin cuota, se activa el relevo formal ya documentado en ese mismo §5.

5. **Captura y verificación de la evidencia realmente probada.** La evidencia deja de ser declarada: se captura en un fichero JSON con esquema cerrado (`head`, `fecha`, `checks[]` con `nombre`, `estado` y `motivo` obligatorio cuando el estado no es `pasado`) y se verifica con el nuevo check determinista [../scripts/check_evidencia.py](../scripts/check_evidencia.py), complementario de [../scripts/check_kaizen.py](../scripts/check_kaizen.py). Además, `check_kaizen.py` **rechaza explícitamente el BOM UTF-8** en cualquier archivo rastreado.

---

## 3. Consecuencias

**Qué se poda (carril `MEDIO`):**

- La rutina Owner → DG → clasificación → handoff → Subdirección: el Subdirector responsable abre el Item y el brief directamente.
- La ceremonia de las plantillas: `plantillas/brief.md` pasa a ≤ 45 líneas operativas y `plantillas/veredicto.md` a un informe de mínimos.
- El rebote de hallazgos menores al autor y la reemisión indefinida de entregables sin `GO`.

**Qué no cambia (intacto por decisión):**

- La Línea Canónica de Veredicto, la caducidad automática del `GO` ante cualquier commit nuevo y la independencia real del juez (§3 de [../FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md)).
- La frontera de seguridad, la higiene `UTF-8`/`LF` y la auditoría determinista de `check_kaizen.py`.
- Los Items con `done-means`, la micro-retrospectiva Kaizen al cierre y los Bloques A/B/C de [../MATRIZ-AUTONOMIA.md](../MATRIZ-AUTONOMIA.md).
- La Vía Completa y la tabla de riesgo del §1 de [../FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md).

---

## 4. Límites

- **No se tocan** [../CONSTITUCION.md](../CONSTITUCION.md), ningún `SOUL.md` real, [../MATRIZ-AUTONOMIA.md](../MATRIZ-AUTONOMIA.md) ni la Vía Completa. Cualquier cambio que lo exigiera se detiene y se reporta como bloqueo (Bloque C).
- **No hay migración a `peqa-ai/peqa-workflows`:** ni dependencia, ni copia de código, ni red. Solo se adoptan prácticas; el manual sigue siendo autónomo.
- **Sin dependencias externas:** los checks nuevos son Python 3.8 con biblioteca estándar, portables a `local` (Linux) y `windows-local` (Windows), sin APIs POSIX exclusivas, sin red y sin dependencias de terceros.
- **Sin publicación en este encargo:** la integración, el `push` y el tag los ejecuta `bot:Subdirector 2` tras la Validación Ciega Independiente con `GO` canónico en línea 1 sobre el `head` exacto.

---

## 5. Cómo se mide

- **Verificación determinista inmediata:** `python3 scripts/check_kaizen.py` (frontera, higiene, BOM, Línea Canónica y enlaces), `python3 scripts/check_kaizen.py --test`, `python3 scripts/check_evidencia.py --test` y `python3 scripts/check_evidencia.py --json <evidencia>` (evidencia de entrega verificada, no declarada).
- **Métricas de proceso:** las 5 métricas base por entrega `MEDIO` del Paso 2.b de [../KAIZEN.md](../KAIZEN.md) (dispatches, rondas por evidencia incompleta, workers perdidos, escalaciones al Owner y tiempo hasta el criterio real de cierre).
- **Criterio de verificación:** en las **próximas 3 entregas** `MEDIO` esas métricas se registran y se comparan; el primer ciclo **establece** la línea base, porque el Piloto A (Item 10) no dejó línea base de tiempos por fase.
- **Convergencia:** si la simplificación no reduce retrabajo ni rondas de validación en esas 3 entregas, la acción se revierte o se ajusta en un nuevo ADR, sin dejar este documento como norma asumida sin verificar.
