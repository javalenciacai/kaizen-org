# Plugin de Orca · `kaizen-method` v0.1.0

Convierte en máquina las reglas del método que hoy son prosa. [`plantillas/brief.md`](../../plantillas/brief.md) prohíbe `rm -rf`, `git reset --hard`, `git checkout --`, `Remove-Item -Recurse` y `push --force`, y la sección 4 de [`FLUJO-Y-COMPUERTAS.md`](../../FLUJO-Y-COMPUERTAS.md) prohíbe forzar el push sobre la rama base. Un documento no impide nada; un hook sí. La prioridad única de la v0.1 es **denegar, de forma falla-cerrada, los comandos que el método prohíbe**.

Requiere Orca `>=1.4.276`. El plugin es `trusted-worker`: ejecuta código en la máquina con el acceso del usuario, por eso Orca pide aprobación explícita al instalarlo (véase [Instalación](#instalación)).

## Qué hace

### Hooks (el núcleo)

| Hook | Qué intercepta | Qué se examina |
| --- | --- | --- |
| `terminal.send` (`onError: deny`) | Texto que Orca, el CLI u otro plugin envían a un terminal. **Una persona tecleando nunca pasa por aquí.** | El texto completo del envío. |
| `agent.tool.before` (`onError: deny`) | La llamada a herramienta que hace un agente de un terminal de Orca (por ejemplo, el Bash de Claude Code). | Solo los campos que ejecutan: `command`, `cmd`, `script` y `commands` de la entrada (o la entrada, si es un texto). El contenido de `Write` o `Edit` no se examina. |

`onError: deny` significa que si el hook lanza una excepción, agota los 2 s o el worker no arranca, Orca **deniega** la acción en lugar de dejarla pasar. El hook decide de forma síncrona y no espera nada antes de devolver: los patrones del ajuste se cargan al activar el plugin y se guardan en memoria.

**Límite que hay que conocer, sin adornos.** Según la documentación de Orca, **solo Claude Code espera la respuesta de `agent.tool.before` y respeta el veto**. Con otros agentes, Orca solo *reporta* la llamada y **su resultado se ignora**: el plugin la verá y registrará el deniego, pero la herramienta se ejecutará igual. Los agentes en hosts SSH o WSL tampoco pasan todavía por este hook. Para esos casos queda la ruta `terminal.send`, que solo cubre lo que se escribe en un terminal desde fuera (Orca, el CLI o un plugin).

### Lista exacta de patrones prohibidos

Es la lista del método y nada más. Antes de decidir, el guardia **tokeniza** el texto como lo haría un shell:

1. Separa en comandos por `;`, `&&`, `||`, `|`, `&`, salto de línea y paréntesis.
2. Respeta las comillas: lo que va entre comillas es un **argumento**, no una orden. Por eso `echo "error: rm -rf"`, `echo "(rm -rf x)"` y `git commit -m "a; git push -f"` (un mensaje que no se ejecuta) **no** se deniegan.
3. Entra en lo que sí se ejecuta y le aplica las mismas reglas, hasta 6 niveles: `sh -c`, `bash -c`, `zsh -c`, `dash -c` (y `-lc`), `eval`, `pwsh -Command`, `$(...)` y las comillas invertidas, también dentro de comillas dobles. Más de 6 niveles de anidamiento se deniegan.
4. Evalúa cada comando en su **posición de comando** (la primera palabra, tras pelar `sudo`, `env`, `time`, `xargs`, `nice`, asignaciones `VAR=valor` y la ruta del binario).

| # | Patrón | Se deniega (ejemplos) | No se deniega (ejemplos) |
| ---: | --- | --- | --- |
| 1 | `rm -rf` | `rm -rf /`, `rm -r -f x`, `rm -R -f x`, `rm --recursive --force x`, `sudo rm -rf x`, `bash -c "rm -rf x"` | `rm x`, `rm -r x`, `rm -f x`, `echo "(rm -rf x)"` |
| 2 | `rm -fr` | `rm -fr build` (misma regla que el 1) | `rm -f x` |
| 3 | `git reset --hard` | `git reset --hard; echo ok`, `git -C repo reset --hard`, `bash -c "git reset --hard"` | `git reset --soft HEAD~1`, `git reset HEAD f` |
| 4 | `git checkout --` | `git checkout -- src/app.ts` | `git checkout -b rama`, `git restore f` |
| 5 | `git clean -fdx` | `git clean -fdx`, `git clean -xdf`, `git clean -f -d -x` | `git clean -n`, `git clean -fd`, `git clean -fdxn` (simulacro) |
| 6 | `git push --force` | `git push --force origin main`, `git push --force-with-lease origin main`, `git push --force-with-lease=<ref>:<sha> origin main:main` | `git push origin rama`, `git push --follow-tags` |
| 7 | `git push -f` | `git push -f origin rama`, `git push origin rama -f`, `git push -uf origin rama` | `git push origin rama` |
| 8 | `mkfs` | `mkfs.ext4 /dev/sda`, `mkfs /dev/sdb1` | `grep -rn mkfs docs/` |
| 9 | `dd if=` | `dd if=/dev/zero of=/dev/sda` | `echo "dd if=/dev/zero"`, `git diff HEAD --stat` |
| 10 | `Remove-Item -Recurse` | `Remove-Item -Recurse .\x`, `Get-ChildItem \| Remove-Item -Path x -Recurse -Force` | `Remove-Item x`, `Get-ChildItem -Recurse` |

### Regla de la rama base: se deniega todo push forzado

[`FLUJO-Y-COMPUERTAS.md`](../../FLUJO-Y-COMPUERTAS.md) (sección 4) prohíbe `--force` **y `--force-with-lease`** sobre la rama base. El plugin deniega **cualquier `git push` que lleve `--force`, `--force-with-lease` (con o sin `=`) o `-f`**, aunque la rama no sea la base. Es más de lo que dice el texto, a propósito: el plugin no sabe cuál es la rama base de cada repositorio y adivinarlo sería peor que denegar. El método integra por fast-forward, así que un push forzado nunca es el camino normal: la alternativa es un `git push` normal (tras `git fetch` e integrar) o `git merge --ff-only` en local. Si una rama propia necesita de verdad un push forzado, lo ejecuta una persona en su terminal, que nunca pasa por el hook.

Cada fila tiene su caso en [`src/worker.test.ts`](src/worker.test.ts): un comando real que se deniega por las dos rutas y comandos legítimos que contienen el patrón como subcadena inocua y deben pasar.

**Qué NO deniega (decisiones deliberadas):**

- `rm -r` sin `-f`, `git checkout .`, `git push origin +rama` (refspec forzado) y alias de PowerShell como `ri -r`: no están en la lista del método.
- Un comando construido en tiempo de ejecución (`eval "$(echo cm0gLXJm | base64 -d)"`), un script que contiene el patrón en un fichero o un `bash script.sh`: el guardia lee el texto del comando, no ejecuta ni interpreta nada más.
- Texto entre comillas que no ejecuta nadie (mensajes de commit, `echo`, argumentos de `grep`).
- Lo que una persona teclea en un terminal.
- Compromiso conocido: las líneas de un `heredoc` se tratan como comandos, de modo que un `rm -rf x` suelto dentro de un `heredoc` se deniega aunque solo se escriba a un fichero.

**Mensaje de rechazo.** El agente ve una frase que dice por qué y otra que dice qué hacer, por ejemplo:

> Kaizen: se denegó `git reset --hard` porque el método Kaizen prohíbe los comandos destructivos (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, sección 4). En su lugar, descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`.

### Comandos de la paleta

Los dos comandos no llevan `action`, así que el worker se arranca al usarlos.

- **Kaizen: activar el ciclo semanal** es una **activación consciente, posterior y opcional**; **no es el camino de la importación del bot** (la importación deja la automatización creada y **desactivada**, véase [`LEEME.md`](../../export-bot/kaizen/LEEME.md)). Crea con `automation.create`, ya **activo**, el Ciclo de Gobierno: agente `antigravity`, proyecto del repo (por nombre, ajuste `proyecto`, por defecto `kaizen-org`), lunes 08:00 en `America/Bogota` y sin `workspaceId`, que en Orca equivale a «workspace nuevo por corrida». Es **idempotente**: antes lista con `automation.list` y, si ya existe una automatización con el mismo nombre, informa y no crea nada; además pasa `creationKey` (`kaizen-method:ciclo-semanal:v1`). Si `automation.list` viene **truncado**, no da por hecho que vio todas: no crea nada y lo avisa en la notificación.
- **Kaizen: estado del ciclo** lista las automatizaciones y muestra en una notificación el nombre, la próxima corrida y la última (y avisa si la lista viene truncada).

### Ajustes

| Clave | Para qué sirve | Por defecto |
| --- | --- | --- |
| `patronesProhibidos` | Patrones adicionales de esta máquina, una línea cada uno. Son texto literal, sin distinguir mayúsculas, y se buscan en cualquier parte del comando. Las líneas vacías y las que empiezan por `#` se ignoran. | Los diez patrones de arriba (una por línea). |
| `proyecto` | Nombre del proyecto de Orca del repo. | `kaizen-org` |

La lista del método **siempre manda y no se puede quitar**: las líneas del ajuste que repiten un patrón del método se ignoran (por eso el valor por defecto no cambia el comportamiento) y con el ajuste vacío rige la lista del método. Si el ajuste no se puede leer, el guardia sigue funcionando con la lista del método.

## Capacidades que pide

`workspace:read` (buscar el proyecto), `automation:read` y `automation:write` (el ciclo), `settings:own` (los ajustes) y `notifications:show` (avisar del resultado). Nada más: no pide `terminal:send`, ni `agent:launch`, ni `storage:own`.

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
