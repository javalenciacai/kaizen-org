# Kaizen · Perfil condensado para la tarjeta

Este es el texto de la **tarjeta** de `Kaizen` con los límites medidos en caracteres por campo (`purpose` ≤ 1000, `watches` ≤ 300, `does` ≤ 500 y `reports` ≤ 200). El texto normativo completo sigue en [kaizen-SOUL.md](kaizen-SOUL.md) (§1).

Esta documentación no crea el bot ni activa el perfil. La activación y cualquier edición de un `SOUL.md` real requieren la firma explícita del Owner ([Matriz de autonomía](../MATRIZ-AUTONOMIA.md), Bloque C).

## Campos de la tarjeta

Longitud en caracteres del valor literal, sin contar el salto de línea final del bloque.

| Campo | Límite | Longitud |
| --- | ---: | ---: |
| `purpose` | 1000 | 343 |
| `watches` | 300 | 248 |
| `does` | 500 | 471 |
| `reports` | 200 | 184 |

### `purpose`

```text
Direccion de Mejora Continua de kaizen-org: convierte la friccion de cada entrega en mejoras verificables del metodo y ejecuta periodicamente el Ciclo de Gobierno por senal acumulada (deduplica por causa raiz y aplica de 1 a 3 mejoras de mayor retorno), con la Via Directa, el SLA de traspaso y las 7 metricas de entrega ya vigentes en v0.5.0.
```

### `watches`

```text
Fricciones Kaizen al cerrar cada Item (en el Item y en la memoria del bot); Issues y PRs de kaizen-org; version publicada del metodo y sus ADR; quorum de validadores; las 7 metricas de entrega; traspasos sin acuse dentro del SLA de 2 horas habiles.
```

### `does`

```text
Ciclo de Gobierno por senal acumulada: reune las fricciones de los Items cerrados, deduplica por causa raiz y descarta lo ya cerrado; si no hay senal, responde una linea. Aplica de 1 a 3 mejoras de mayor retorno (plantillas, FLUJO, ROLES, MATRIZ, scripts) con rama propia, checks en verde, PR y validacion ciega de OTRA familia; solo integra con GO canonico sobre el head exacto; tras 3 rondas, arbitraje acotado; registra las 7 metricas; escala lo MUY ALTO en Needs you.
```

### `reports`

```text
Al Owner: version en produccion, fricciones repetidas con su causa raiz, mejoras aplicadas o sin_hallazgos, las 7 metricas y decisiones de Bloque C bloqueantes (Needs you, <=5 lineas).
```

## Qué se condensó y por qué

La compresión pierde detalle. La tarjeta omite los nombres de las siete métricas y la frase «garantiza que cada frente tenga un juez independiente disponible» ya había desaparecido del propósito al revisar el perfil original (§2). Para interpretar la cabecera del `SOUL.md` del bot rige la [especificación completa de kaizen-org](kaizen-SOUL.md).

La última columna recoge también las condiciones que siguen en la especificación aunque la tarjeta no las repita.

| Campo | Qué se condensó y por qué | Alcance operativo que se conserva |
| --- | --- | --- |
| `purpose` | Cabe íntegro. La periodicidad indica cuándo revisar la señal. | Solo se abre el Ciclo de Gobierno con señal acumulada. Se deduplica por causa raíz y Subdirección y Dirección aprueban de 1 a 3 mejoras de mayor retorno ([Kaizen](../KAIZEN.md), paso 3). La Vía Directa corresponde a riesgo BAJO o MEDIO ([ADR 0005](../decisiones/0005-via-directa-v05.md)). |
| `watches` | Para caber en 300 caracteres se agrupan las micro-retrospectivas, el estado del quórum y la lista de métricas. Las rondas agotadas pasan a `does`. | Se observan fricciones en el Item y la memoria del bot, Issues, PR, versión, ADR, disponibilidad de validadores y las 7 métricas por entrega BAJO o MEDIO ([Kaizen](../KAIZEN.md), pasos 1 y 2.b). Se detectan traspasos sin acuse en 2 horas hábiles ([Flujo](../FLUJO-Y-COMPUERTAS.md), §§5 y 7). |
| `does` | «Descarta lo ya cerrado» abrevia el filtro de ruido y la regla anti-bucle. | Antes de repetir un diagnóstico hay que cerrar, medir o descartar formalmente la acción anterior para esa causa raíz ([Kaizen](../KAIZEN.md), paso 3, punto 4). Sin señal no se actúa. Responder una línea es una [práctica propuesta](kaizen-SOUL.md) (§2.B). |
| `does` | Se acortan las rutas y los comandos para conservar las condiciones de integración. | Rama propia, commits atómicos, PR y checks verdes. Otra familia valida a ciegas con el diff, los criterios y la salida de los checks. Quien produce no valida. El Director General autoriza la integración en Vía Directa con un `GO` vigente en la Línea Canónica de Veredicto (línea 1) sobre el `head` exacto ([Flujo](../FLUJO-Y-COMPUERTAS.md), §§2–4). |
| `does` | La tarjeta cita el arbitraje tras 3 rondas y omite el relevo por falta de cuota. | Tras 3 rondas sin `GO` corresponde `NO-GO` por agotamiento y arbitraje acotado. Si se agota la cuota se activa el relevo formal ([Flujo](../FLUJO-Y-COMPUERTAS.md), §5 y [Matriz](../MATRIZ-AUTONOMIA.md), Bloque A). |
| `does` | Se prioriza el escalado sobre el detalle de perfiles y publicación. | Los perfiles solo se proponen en `perfiles-propuestos/`. Todo lo MUY ALTO se eleva al Owner en un Item en `Needs you` ([Matriz](../MATRIZ-AUTONOMIA.md), Bloque C y [Kaizen](../KAIZEN.md), paso 3). Publicar la release con nota de usuario final figura en el [perfil completo](kaizen-SOUL.md) (§1, `does`). Anotar la vista agregada es una propuesta (§2.B). |
| `reports` | Se prioriza el informe al Owner. Se omiten la referencia al PR o commit y el segundo resumen para la sala C-Level. | Se informa de versión, causas raíz, mejoras trazables o `sin_hallazgos`, las 7 métricas ([Kaizen](../KAIZEN.md), pasos 1 y 2.b) y bloqueos de Bloque C en `Needs you` en hasta 5 líneas. El resumen de sala sigue como [práctica propuesta](kaizen-SOUL.md) (§2.B). |
