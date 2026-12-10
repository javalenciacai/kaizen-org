# Índice de Decisiones de Arquitectura (ADRs)

Registro cronológico de las decisiones estructurales que gobiernan `kaizen-org`. Toda decisión aceptada forma parte de la Capa 1 del Manual Corporativo ([MEMORIA-Y-CONTEXTO.md](../MEMORIA-Y-CONTEXTO.md)).

| ID | Fecha | Estado | Título | Resumen |
| :---: | :---: | :---: | :--- | :--- |
| [0001](0001-fundacion-kaizen-org.md) | 2026-11-24 | Aceptada | Fundación de `kaizen-org` sobre Orca nativo | Define la identidad `kaizen-org`, el organigrama de 3 capas, la herencia metodológica de `ai-factory-method` v0.6.0, los descartes de raíz y el plan por Fases 1, 2 y 3. |
| [0002](0002-activacion-perfiles-bloque-b-y-fase2.md) | 2026-11-25 | Aceptada | Activación de perfiles directivos, Bloque B, publicación pública e inicio de Fase 2 | Ratifica los `SOUL.md` de Dirección y Subdirección, promueve `MATRIZ-AUTONOMIA.md` con Bloque B activo (Bloque C intacto), habilita publicación pública, añade `scripts/check_kaizen.py` y abre propuestas Fase 2 de especialistas. |
| [0003](0003-ejecucion-fase2-especialistas-y-reglas-orca.md) | 2026-11-25 | Aceptada | Ejecución de Fase 2, activación de especialistas, reglas de Orca y refuerzo de check_kaizen | Ratifica la activación de los 5 especialistas bajo Bloque C, `core.autocrlf=input`, apagado del Lote 1, reglas de salas grupales/workers remotos, política `.atl/` y endurecimiento de `check_kaizen.py`. |
| [0004](0004-simplificacion-hibrida-v04.md) | 2026-12-02 | Aceptada | Simplificación híbrida del carril `MEDIO` (Opción B) y verificación de la evidencia realmente probada | Adopta 5 prácticas de `peqa-ai/peqa-workflows` sin migrar: brief corto con decisiones ya resueltas, responsable único por conjunto de archivos (autor ≠ juez), informe de mínimos, tope de 3 rondas con relevo y verificación de la evidencia de entrega (`scripts/check_evidencia.py`) más rechazo de BOM en `check_kaizen.py`. |
| [0005](0005-via-directa.md) | 2026-12-10 | Aceptada | Vía Directa para BAJO y MEDIO | Despacho directo, PR a cargo del worker, revisión por riesgo, SLA de acuse y worktree obligatorio. |
