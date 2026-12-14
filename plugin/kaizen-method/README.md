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

Es la lista del método y nada más. Cada patrón es una expresión regular **sin distinguir mayúsculas** que solo cuenta cuando aparece **como orden**: al inicio del texto, tras `;`, `&&`, `||`, `|`, `(`, `{`, un salto de línea, `` ` `` o `$(`, o dentro de `sh -c "..."`/`bash -c`/`pwsh -Command`. Admite como prefijo `sudo`, `env`, `time`, `xargs`, asignaciones `VAR=valor` y la ruta del binario. Así `echo "error: rm -rf"` no se deniega y `bash -c "rm -rf dist"` sí.

| # | Patrón | Se deniega (ejemplos) | No se deniega (ejemplos) |
| ---: | --- | --- | --- |
| 1 | `rm -rf` | `rm -rf build`, `/bin/rm -Rf x`, `rm -r -f x`, `rm --recursive --force x`, `sudo rm -rf x` | `rm x`, `rm -r x`, `rm -f x` |
| 2 | `rm -fr` | `rm -fr build` (mismo patrón que el 1) | `rm -f x` |
| 3 | `git reset --hard` | `git reset --hard HEAD~1`, `git -C repo reset --hard` | `git reset --soft HEAD~1`, `git reset HEAD f` |
| 4 | `git checkout --` | `git checkout -- src/app.ts` | `git checkout -b rama`, `git restore f` |
| 5 | `git clean -fdx` | `git clean -fdx`, `git clean -xfd` | `git clean -n`, `git clean -fd` |
| 6 | `git push --force` | `git push --force origin main` | `git push --force-with-lease`, `git push --follow-tags` |
| 7 | `git push -f` | `git push -f origin rama`, `git push origin rama -f` | `git push origin rama` |
| 8 | `mkfs` | `mkfs.ext4 /dev/sdb1` | `grep -rn mkfs docs/` |
| 9 | `dd if=` | `dd if=/dev/zero of=/dev/sda` | `git diff HEAD --stat` |
| 10 | `Remove-Item -Recurse` | `Remove-Item -Path x -Recurse -Force`, `Get-ChildItem \| Remove-Item -Recurse` | `Remove-Item x`, `Get-ChildItem -Recurse` |

Cada fila tiene su caso en [`src/worker.test.ts`](src/worker.test.ts): un comando real que se deniega por las dos rutas y comandos legítimos que contienen el patrón como subcadena inocua y deben pasar.

**Qué NO deniega (decisiones deliberadas):**

- `git push --force-with-lease`: el [FLUJO](../../FLUJO-Y-COMPUERTAS.md) lo prohíbe solo sobre la rama base y eso depende de la rama, no del texto del comando.
- `rm -r` sin `-f`, `git checkout .`, `git push origin +rama` (refspec forzado) y alias de PowerShell como `ri -r`: no están en la lista del método.
- Un comando construido en tiempo de ejecución (`eval "$(echo cm0gLXJm | base64 -d)"`), un script que contiene el patrón en un fichero o un `bash script.sh`: el guardia lee texto, no ejecuta ni interpreta.
- Un `;`, `&&` o `|` **dentro de comillas** cuenta como separador (por ejemplo `git commit -m "a; git push -f"` se deniega). Es el lado seguro del compromiso: se prefiere un falso positivo a dejar pasar `bash -c "...; rm -rf x"`. Una línea suelta `rm -rf x` dentro de un `heredoc` también se deniega.
- Lo que una persona teclea en un terminal.

**Mensaje de rechazo.** El agente ve una frase que dice por qué y otra que dice qué hacer, por ejemplo:

> Kaizen: se denegó `git reset --hard` porque el método Kaizen prohíbe los comandos destructivos (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, sección 4). En su lugar, descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`.

### Comandos de la paleta

Los dos comandos no llevan `action`, así que el worker se arranca al usarlos.

- **Kaizen: activar el ciclo semanal** crea con `automation.create` el Ciclo de Gobierno: agente `antigravity`, proyecto del repo (por nombre, ajuste `proyecto`, por defecto `kaizen-org`), lunes 08:00 en `America/Bogota` y sin `workspaceId`, que en Orca equivale a «workspace nuevo por corrida». Es **idempotente**: antes lista con `automation.list` y, si ya existe una automatización con el mismo nombre, informa y no crea nada; además pasa `creationKey` (`kaizen-method:ciclo-semanal:v1`) para que Orca tampoco duplique si dos ejecuciones coinciden.
- **Kaizen: estado del ciclo** lista las automatizaciones y muestra en una notificación el nombre, la próxima corrida y la última.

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

`release-entry` hashea el `HEAD` ya commiteado del plugin, así que se genera **después** de commitear el plugin:

```sh
orca plugin release-entry plugin/kaizen-method --json > orca-catalog.json
orca plugin validate orca-catalog.json
```
