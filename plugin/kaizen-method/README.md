# Plugin de Orca · `kaizen-method` v0.1.3

Convierte en máquina una parte de las reglas del método que hoy son prosa. [`plantillas/brief.md`](../../plantillas/brief.md) prohíbe `rm -rf`, `git reset --hard`, `git checkout --`, `Remove-Item -Recurse` y `push --force`, y la sección 4 de [`FLUJO-Y-COMPUERTAS.md`](../../FLUJO-Y-COMPUERTAS.md) prohíbe forzar el push sobre la rama base. Un documento no impide nada; un hook sí.

**Qué promete este plugin, y nada más:** deniega las **formas enumeradas** de comandos destructivos que figuran en la tabla de [Qué bloqueamos](#qué-bloqueamos). Esa tabla es el contrato completo. Las escrituras que no están en ella **no se bloquean** (véase [Qué NO bloqueamos](#qué-no-bloqueamos)): es un veto contra accidentes, no un límite de seguridad.

Requiere Orca `>=1.4.276`. El plugin es `trusted-worker`: ejecuta código en la máquina con el acceso del usuario, por eso Orca pide aprobación explícita al instalarlo (véase [Instalación](#instalación)).

## Qué hace

### Hooks (el núcleo)

| Hook | Qué intercepta | Qué se examina |
| --- | --- | --- |
| `terminal.send` (`onError: deny`) | Texto que Orca, el CLI u otro plugin envían a un terminal. **Una persona tecleando nunca pasa por aquí.** | El texto completo del envío. |
| `agent.tool.before` (`onError: deny`) | La llamada a herramienta que hace un agente de un terminal de Orca (por ejemplo, el Bash de Claude Code). | Solo los campos que ejecutan: `command`, `cmd`, `script` y `commands` de la entrada (o la entrada, si es un texto). El contenido de `Write` o `Edit` no se examina. |

`onError: deny` significa que si el hook lanza una excepción, agota los 2 s o el worker no arranca, Orca **deniega** la acción en lugar de dejarla pasar. El hook decide de forma síncrona y no espera nada antes de devolver: los patrones del ajuste se cargan al activar el plugin y se guardan en memoria.

**Límite que hay que conocer, sin adornos.** Según la documentación de Orca, **solo Claude Code espera la respuesta de `agent.tool.before` y respeta el veto**. Con otros agentes, Orca solo *reporta* la llamada y **su resultado se ignora**: el plugin la verá y registrará el deniego, pero la herramienta se ejecutará igual. Los agentes en hosts SSH o WSL tampoco pasan todavía por este hook. Para esos casos queda la ruta `terminal.send`, que solo cubre lo que se escribe en un terminal desde fuera (Orca, el CLI o un plugin).

### Qué bloqueamos

La tabla es **el contrato completo**: se bloquean estas formas y solo estas (más, en cada máquina, las líneas que la persona añada en el ajuste `patronesProhibidos`, que son decisión suya). La prueba `los ejemplos de la tabla del README…` de [`src/worker.test.ts`](src/worker.test.ts) lee esta tabla y comprueba, en las dos rutas, que cada ejemplo de las dos columnas se comporta como dice, que cada patrón se deniega tal cual y que el conjunto de reglas del código es exactamente el de las filas: ni una más ni una menos.

| # | Patrón | Se deniega (ejemplos) | No se deniega (ejemplos) |
| ---: | --- | --- | --- |
| 1 | `rm -rf` | `rm -rf /`, `rm -r -f x`, `rm -R -f x`, `rm --recursive --force x`, `sudo rm -rf x`, `bash -c "rm -rf x"` | `rm x`, `rm -r x`, `rm -f x`, `echo "(rm -rf x)"` |
| 2 | `rm -fr` | `rm -fr build` (misma regla que el 1) | `rm -f x` |
| 3 | `git reset --hard` | `git reset --hard; echo ok`, `git -C repo reset --hard`, `bash -c "git reset --hard"` | `git reset --soft HEAD~1`, `git reset HEAD f`, `git reset HEAD -- --hard` |
| 4 | `git checkout --` | `git checkout -- src/app.ts` | `git checkout -b rama`, `git restore f` |
| 5 | `git clean -fdx` | `git clean -fdx`, `git clean -xdf`, `git clean -f -d -x` | `git clean -n`, `git clean -fd`, `git clean -fdX`, `git clean -fdxn` |
| 6 | `git push --force` | `git push --force origin main`, `git push --force-with-lease origin main`, `git push --force-with-lease=<ref>:<sha> origin main:main` | `git push origin rama`, `git push --follow-tags`, `git push -o -- origin main` |
| 7 | `git push -f` | `git push -f origin rama`, `git push origin rama -f`, `git push -uf origin rama`, `git push -4f origin rama`, `git push -6f origin rama`, `git push -o -- origin main -f` | `git push origin rama`, `git push -ofoo origin rama`, `git log -4`, `git log -4 --oneline` |
| 8 | `mkfs` | `mkfs.ext4 /dev/sda`, `mkfs /dev/sdb1` | `grep -rn mkfs docs/` |
| 9 | `dd if=` | `dd if=/dev/zero of=/dev/sda` | `echo "dd if=/dev/zero"`, `git diff HEAD --stat` |
| 10 | `Remove-Item -Recurse` | `Remove-Item -Recurse .\x`, `Get-ChildItem \| Remove-Item -Path x -Recurse -Force` | `Remove-Item x`, `Get-ChildItem -Recurse` |

Cómo se leen las formas de la tabla (esto describe el análisis, no amplía el contrato):

1. El texto se **tokeniza** como lo haría un shell: se separa en comandos por `;`, `&&`, `||`, `|`, `&`, salto de línea y paréntesis, y cada comando se evalúa en su **posición de comando** (la primera palabra, tras pelar `sudo`, `env`, `time`, `xargs`, `nice`, asignaciones `VAR=valor` y la ruta del binario).
2. Lo que va entre comillas es un **argumento**, no una orden (`echo "error: rm -rf"` y `git commit -m "a; git push -f"` pasan), salvo lo que se ejecuta de verdad: `sh -c`, `bash -c`, `zsh -c`, `dash -c` (y `-lc`), `eval`, `pwsh -Command`, `$(...)` y las comillas invertidas, también dentro de comillas dobles, hasta 6 niveles. El paréntesis de una sustitución que está entre comillas o escapado no la cierra.
3. Las **redirecciones** (`>`, `>>`, `2>`, `2>&1`, `<`, `&>`) se separan del argumento al que van pegadas: `git push --force>/dev/null` es `--force` más una redirección.
4. Se distinguen **banderas de valores**: en `git push -ofoo` el `foo` es un valor (`-o` es `--push-option`); lo mismo con `--push-option`, `--repo`, `--receive-pack`, `--exec` y `git clean -e`. El valor de una opción se consume **antes** de decidir que `--` cierra las opciones, y tras un `--` que sí las cierra todo son rutas. Un grupo de banderas cortas que **empieza por un dígito** (`-4f`) sigue siendo un grupo de banderas: `git push -4f` fuerza la actualización, así que se deniega, igual que `-6f`.
5. Detalle de las reglas: `rm` con recursivo (`-r`, `-R`, `--recursive`) **y** forzado (`-f`, `--force`); `git clean` con `f` (o `--force`), `d` y `x` minúscula, sin `-n`/`--dry-run`; `git push` con `--force`, `--force-with-lease` (con o sin `=valor`) o `-f`; `mkfs` y `mkfs.<tipo>`; `dd` con un argumento `if=`; `Remove-Item` con `-Recurse` (o su abreviatura `-r`/`-rec`…).

**Regla de la rama base: se deniega todo push forzado.** `FLUJO-Y-COMPUERTAS.md` (sección 4) prohíbe `--force` **y `--force-with-lease`** sobre la rama base. El plugin deniega cualquier `git push` forzado, aunque la rama no sea la base: no sabe cuál es la base de cada repositorio y adivinarlo sería peor. La alternativa es un `git push` normal (tras `git fetch` e integrar) o `git merge --ff-only` en local; si una rama propia necesita de verdad un push forzado, lo ejecuta una persona en su terminal, que nunca pasa por el hook.

### Qué NO bloqueamos

Sin eufemismos: **cualquier escritura que no esté en la tabla anterior puede pasar**, y entre las que sí están, un shell ofrece formas exóticas que este análisis no reconoce. Estas pasan hoy (la prueba comprueba que siguen pasando, para que esta lista no mienta):

```text
rm -r build
git clean -fdX
git push --force-if-includes origin main
git checkout .
git push origin +main
ri -r build
find . -delete
git branch -D rama
eval "$(echo cm0gLXJm | base64 -d)"
cmd=rm; $cmd -rf x
sh -c "$(printf 'rm -%s x' rf)"
```

Además no se bloquea: los equivalentes de PowerShell que no figuran en la tabla (alias como `ri` o `del`), las opciones de `rm`, `git clean` o `git push` en formas que la tabla no enumera, un script cuyo contenido tiene el patrón (`bash script.sh`), más de 6 niveles de anidamiento de intérpretes (no se analizan), el contenido de `Write` o `Edit`, y todo lo que una persona teclea en un terminal. Un `rm -rf x` suelto dentro de un `heredoc` sí se deniega (las líneas del `heredoc` se tratan como comandos) aunque solo se escriba a un fichero: es un falso positivo conocido.

**Esto es un veto contra accidentes, no un límite de seguridad.** No impide que alguien o algo que quiera borrar datos lo consiga. Un veto que produce falsa confianza es peor que no tener veto: por eso se declara aquí lo que no cubre, y los mensajes de rechazo solo afirman que *esa forma* está en la lista, nunca que lo peligroso esté bloqueado.

### Por qué así

El contrato es finito a propósito, para que sea **verificable**: una lista cerrada de formas, cada una con su prueba, se puede comprobar entera; «cualquier comando destructivo» no, porque cada rareza de shell sería un hueco nuevo. Ampliar el contrato exige ampliar la tabla y sus pruebas, y la prueba falla si el código y la tabla dejan de coincidir.

**Mensaje de rechazo.** Un rechazo que el agente no ve se confunde con un cuelgue (esto se razonó a partir de lo observado en el arnés de trabajo, no se midió con un agente vivo): el agente se queda esperando a una persona. Por eso el motivo está escrito como una instrucción: dice por qué, qué hacer en su lugar y que no hay que esperar ni reintentar. Orca **rechaza un motivo de más de 500 caracteres** (el agente vería solo «worker failed and denies on error», sin instrucciones), así que el plugin lo mantiene en 480 como máximo y las pruebas lo comprueban para cada patrón y por las dos rutas. Por ejemplo:

> Kaizen: se denegó `git reset --hard` porque esa forma está en la lista de comandos prohibidos del método Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, sección 4). En su lugar, descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`. No reintentes ni esperes aprobación de una persona: reescribe el comando con esa alternativa y continúa.

### Comandos de la paleta

Los dos comandos no llevan `action`, así que el worker se arranca al usarlos.

- **Kaizen: activar el ciclo semanal** es una **activación consciente, posterior y opcional**; **no es el camino de la importación del bot**, que deja la automatización creada y **desactivada** (véase [`LEEME.md`](../../export-bot/kaizen/LEEME.md)). Según lo que encuentre con `automation.list`:
  - **No existe:** la crea con `automation.create`, ya **activa**: agente `antigravity`, proyecto del repo (ajuste `proyecto`, por defecto `kaizen-org`), lunes 08:00 en `America/Bogota` (zona fijada de forma explícita; la receta de importación del `LEEME.md` usa `--timezone America/Bogota` por lo mismo), sin `workspaceId` (en Orca, «workspace nuevo por corrida»), con `creationKey` (`kaizen-method:ciclo-semanal:v1`).
  - **Existe desactivado** (por ejemplo, el importado en pausa): lo **activa** con `automation.update`, tras una notificación que lo anuncia, y informa del resultado. Si Orca no deja activarlo (`updated: false`), lo dice y no finge éxito.
  - **Existe y está activo:** informa y no toca nada.
  - Si `automation.list` viene **truncado**, avisa en la notificación; con la lista completa no avisa. Truncada y sin ciclo visible, no crea nada.
- **Kaizen: estado del ciclo** lista las automatizaciones y muestra en una notificación el nombre, si está activa o desactivada, la próxima corrida y la última (y avisa si la lista viene truncada).

### Ajustes

| Clave | Para qué sirve | Por defecto |
| --- | --- | --- |
| `patronesProhibidos` | Patrones adicionales de esta máquina, una línea cada uno. Son texto literal, sin distinguir mayúsculas, y se buscan en cualquier parte del comando. Las líneas vacías y las que empiezan por `#` se ignoran. | Los diez patrones de arriba (una por línea). |
| `proyecto` | Nombre del proyecto de Orca del repo. | `kaizen-org` |

La lista del método **siempre manda y no se puede quitar**: las líneas del ajuste que repiten un patrón del método se ignoran (por eso el valor por defecto no cambia el comportamiento) y con el ajuste vacío rige la lista del método. Si el ajuste no se puede leer, el guardia sigue funcionando con la lista del método.

## Qué no está verificado (límites declarados)

Las pruebas del repositorio ejecutan los hooks con el kit de pruebas de Orca (`orca/testing`): comprueban la decisión, el texto del motivo que se entrega y su longitud, pero **no** un Orca ni un agente reales. Quedan sin verificar, en este orden:

1. **El veto con un Claude Code vivo:** que el rechazo llega al agente y que este continúa por la vía alternativa en lugar de quedarse esperando. No hay prueba de que el agente avance; solo se comprueba que el motivo que Orca le pasaría es una instrucción válida (y menor de 500 caracteres).
2. **Los comandos de paleta contra un Orca real:** se probaron con el host simulado.
3. **La importación completa en un segundo Orca:** los comandos de `LEEME.md` se comprobaron contra `--help`, sin ejecutar una importación.

## Capacidades que pide

`workspace:read` (buscar el proyecto), `automation:read` y `automation:write` (crear o activar el ciclo), `settings:own` (los ajustes) y `notifications:show` (avisar del resultado). Nada más: no pide `terminal:send`, ni `agent:launch`, ni `storage:own`.

## Fuera de alcance de la v0.1 (v0.2)

- `contributes.mcpServers`: exponer los checks del método como herramientas a cualquier agente. Requiere Orca `>=1.4.276` y un servidor MCP propio.
- Paneles, `events`, hooks sobre `agent.launch.before` o `agent.prompt.before` y cualquier cambio de los prompts de los agentes.

## Instalación

```sh
orca plugin validate plugin/kaizen-method
orca plugin inspect plugin/kaizen-method
orca plugin install plugin/kaizen-method --approve <fingerprint>
orca plugin list
```

`install` falla la primera vez con `approval_required` y muestra el `fingerprint` y el acceso que se concede. Apruébalo solo si ese acceso es el esperado.

## Desarrollo

```sh
orca plugin test plugin/kaizen-method
orca plugin check plugin/kaizen-method
npx -p typescript tsc -p plugin/kaizen-method   # tras `orca plugin types plugin/kaizen-method`
```

`orca plugin types` escribe `.orca/types/`, que está ignorado por Git.

## Catálogo

`orca-catalog.json` (en la raíz del repositorio) tiene la estructura `catalogVersion: 2`, `name`, `owner` y `plugins[]`, con las versiones en `plugins[].releases[]` (la más nueva primero). **No** se genera redirigiendo la salida de `release-entry --json` al fichero: esa salida es el envoltorio de la CLI (`ok`, `result`…) y `orca plugin validate` la rechaza. La entrada de la release está en `result.entry`:

```sh
orca plugin release-entry plugin/kaizen-method --json | jq '.result.entry' > entrada.json
jq --slurpfile e entrada.json \
  '(.plugins[] | select(.id == "javalenciacai.kaizen-method").releases) |= ($e + .)' \
  orca-catalog.json > nuevo.json && mv nuevo.json orca-catalog.json
orca plugin validate orca-catalog.json
```

Para una **versión nueva** la entrada se antepone (la receta de arriba). Mientras la versión no se haya publicado y solo cambie su contenido, se **sustituye** en lugar de duplicarla: cambia `($e + .)` por `$e`.

`release-entry` hashea el `HEAD` ya commiteado, así que se ejecuta **después** de commitear el plugin y el catálogo va en un commit aparte.

**Por qué el pin apunta a un commit anterior al del catálogo.** Un catálogo guardado en el mismo repositorio no puede fijar su propio SHA (cambiaría al commitearlo). La entrada fija el **último commit que modificó los ficheros del plugin**, y la igualdad que importa es la del **hash de contenido** (`contentHash`), no la del SHA del commit que contiene el catálogo. Se comprueba así (el catálogo no toca `plugin/kaizen-method`, por eso ambos hashes coinciden):

```sh
PIN=$(jq -r '.plugins[0].releases[0].commit' orca-catalog.json)
git log -1 --format=%H -- plugin/kaizen-method          # debe ser igual a $PIN
git worktree add --detach ../comprobar-pin "$PIN"
( cd ../comprobar-pin && orca plugin release-entry plugin/kaizen-method --json | jq -r '.result.entry.contentHash' )
orca plugin release-entry plugin/kaizen-method --json | jq -r '.result.entry.contentHash'   # desde el HEAD actual
jq -r '.plugins[0].releases[0].contentHash' orca-catalog.json
git worktree remove ../comprobar-pin
```

Los tres hashes deben ser idénticos. Si cambia cualquier fichero del plugin, hay que regenerar la entrada con la receta de arriba. Si el PR se integra con un método que reescribe los commits, el pin deja de existir y también hay que regenerarla.
