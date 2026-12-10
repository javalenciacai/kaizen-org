# ADR 0005 · Vía Directa para BAJO y MEDIO

- **ID** · 0005
- **Fecha** · 2026-12-10
- **Estado** · Aceptada por el Owner
- **Versión** · v0.5.0

## 1. Contexto

Las entregas individuales atravesaban varios traspasos entre Dirección, Subdirección, autor y juez. En un piloto de Fase 3, un handoff quedó sin atención durante 15 días tras agotarse la cuota del harness receptor. El uso irregular de worktrees permitió editar directamente la rama principal de algunos checkouts.

## 2. Decisión

- El bot receptor despacha directamente al autor de cambios individuales `BAJO` y `MEDIO`, incluido el Director General. Usa un worktree hijo con Item asociado y prefiere `claude` o `codex`. Todo cambio de código se hace en un worktree aislado y con rama propia.
- El worker mantiene el PR hasta dejarlo listo. Los checks deterministas y una revisión automática de otra familia se registran sobre el mismo `head`, con la Línea Canónica en una sola línea. `ALTO` y `MUY ALTO` requieren validación ciega independiente.
- Subdirección coordina iniciativas largas, multi-repo o multi-fase. El Director General autoriza el merge de Vía Directa.
- Cada emisor programa en Orca la comprobación del acuse en ≤2 horas hábiles. Ante falta de acuse o fallo de cuota, comprueba la ejecución y gestiona relevo o escalamiento. Se prohíbe compartir simultáneamente `antigravity` entre autores y jueces.

## 3. Consecuencias

- El camino entre recepción y PR listo tiene un coordinador y un autor responsables. El control sobre el `head` exacto permite repetir las compuertas tras cada corrección.
- Los checks deterministas y el servicio de revisión de otra familia deben estar disponibles para declarar un PR listo.
- Kaizen mide el lead time desde la apertura del Item hasta PR listo. Las próximas tres entregas establecen una línea base que excluye el tiempo de autorización y merge.
- Los tres perfiles propuestos quedan versionados para su aplicación bajo Bloque C.
