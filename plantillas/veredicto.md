veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40|sha256:64hex>

- **Item:** `<referencia-del-item>` · **Riesgo:** `BAJO` | `MEDIO` | `ALTO` | `MUY ALTO`
- **Rama evaluada:** `<rama>` · **Head evaluado:** `<sha40>`
- **Línea 2:** en blanco por defecto; insertar `cierra: <referencia-veredicto-previo>` solo al levantar o cerrar un `NO-GO` anterior (§3 de [FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md)).
- **Entradas auditadas:** diff/`head` exacto + criterios del brief + checks deterministas reproducidos por el juez (cero conversación del autor).

## 1. Criterio → evidencia

| # | Criterio | Estado | Evidencia (`ruta:línea@sha` o comando) |
| :-: | :--- | :---: | :--- |
| 1 | `<criterio 1>` | `CUMPLE` / `FALLA` | `<ruta:línea@sha>` |
| 2 | `<criterio 2>` | `CUMPLE` / `FALLA` | `<comando>` → exit `0` |

## 2. Hallazgos materiales

> `Ninguno.` si el veredicto es `GO`.

1. **[BLOQUEANTE]** `<incumplimiento objetivo>`
   - **Ubicación:** `<ruta:línea@sha>`
   - **Impacto:** `<desviación frente al brief o la constitución>`
   - **Condición para cerrar:** `<cambio verificable que permite emitir GO>`

## 3. Recomendaciones (máximo 3, accionables)

1. `<acción concreta sobre el entregable>`

## 4. Riesgo residual

`<riesgo que permanece tras el veredicto, o \`sin_hallazgos\`>`

## 5. Caducidad del `GO`

Este veredicto aplica **exclusivamente** al `head` de la línea 1. Cualquier commit, amend o rebase nuevo lo invalida y exige re-validación independiente sobre el `head` nuevo.

## 6. Versión reducida para `BAJO`/`MEDIO` (revisión cruzada de la Vía Directa)

En `BAJO` y `MEDIO` el revisor es un agente de **otra familia de modelo** que el autor y puede publicar el veredicto como revisión del PR o nota del Item, **íntegro y sin edición del autor**. Se conserva la línea 1 canónica, la línea 2 `cierra:` cuando proceda y la caducidad del `GO`; el cuerpo se reduce a:

- **Hallazgos materiales:** solo los bloqueantes (`Ninguno.` si es `GO`), con ubicación `ruta:línea@sha` y condición para cerrar.
- **Recomendaciones:** hasta 3, accionables.
- **Omitidos:** la tabla criterio → evidencia y el riesgo residual son opcionales.
