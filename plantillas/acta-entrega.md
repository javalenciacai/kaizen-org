estado: LISTO_PARA_VALIDACION | PARCIAL | BLOQUEADO · item: <referencia-del-item>

# Acta de entrega: <Título del encargo>

## 1. Resumen ejecutivo

<Máximo 4 líneas explicando qué se construyó o resolvió, qué se comprobó y qué paso sigue.>

## 2. Identificación Git

- **Entorno lógico:** `local` | `windows-local`
- **Repositorio:** `<nombre-repo>`
- **Rama:** `<nombre-rama-worktree>` · **PR:** `<url-del-pr>` (checks/CI: `verdes` / `pendientes`)
- **Head (`sha40`):** `<sha40-completo>`
- **Estado del árbol:** `git status --porcelain` vacío (`sí` / `no`)
- **Temporales y clones propios eliminados:** `sí` / `no` (ningún clon ni directorio desechable pendiente)

## 3. Archivos modificados o creados

- `<ruta/relativa/archivo-1>` — <cambio breve>
- `<ruta/relativa/archivo-2>` — <cambio breve>

## 4. Salida de checks deterministas y frontera de seguridad

| Verificación | Comando ejecutado | Resultado | Evidencia resumida |
| :--- | :--- | :--- | :--- |
| Pruebas / contrato | `<comando>` | `PASS` / `FAIL` | `<conteo o salida breve>` |
| Higiene `LF` / formato | `<comando>` | `PASS` / `FAIL` | `<0 archivos CRLF>` |
| Frontera de seguridad | `<comando>` | `PASS` / `FAIL` | `<0 secretos, 0 UUIDs, 0 rutas privadas>` |
| Enlaces / integridad | `<comando>` | `PASS` / `FAIL` | `<todos los enlaces válidos>` |
| Revisión automática (otra familia) | `<harness/juez>` | `GO` / `NO-GO` | `<referencia a la Línea Canónica sobre el head>` |

- **Nombres de tests del diff:** `cumplen` | `no aplica (sin tests nuevos ni modificados)` — cada nombre describe la funcionalidad o el atributo de calidad que prueba, sin número, orden, ronda ni nombre de función interna, y su título coincide con lo que el cuerpo comprueba (lista aquí cualquier excepción y su motivo).
- **Evidencia de uso de engram y codebase:** `engram: <n> consultas y <n> guardados · codebase: <n> consultas, índice del worktree <sí|no>` (si una herramienta no aplica porque no hay código o contexto aplicable, `engram: no aplica (<motivo>)` o `codebase: no aplica (<motivo>)`, por separado; si un MCP no estuvo disponible, el motivo).
- **Índice de grafo del worktree:** `indice de grafo: eliminado` | `indice de grafo: no aplica (<motivo>)` (eliminado con `delete_project` antes de retirar el worktree; no aplica si no indexaste un worktree efímero).
- **Config del repo base:** `config del repo base: limpia` | `config del repo base: corregida` (`git config --get core.worktree` del checkout base salió vacío al cerrar; `corregida` si hubo que quitar la clave y se registró la fricción con su causa raíz; los árboles temporales solo con `git worktree add` o clon independiente).

## 5. Riesgos, supuestos o pendientes

- <Ninguno, o listar de forma honesta cualquier límite, riesgo residual o pendiente exacto.>

## 6. Micro-retrospectiva Kaizen

> Completar con `sin_hallazgos` o con 1 a 2 fricciones reales verificables siguiendo [plantillas/kaizen-friccion.md](kaizen-friccion.md).

- **Estado Kaizen:** `sin_hallazgos` | `con_hallazgos`
- **Fricción 1 (opcional):** <Hecho verificable · impacto · propuesta puntual>
- **Fricción 2 (opcional):** <Hecho verificable · impacto · propuesta puntual>
