# Plugin de Orca · `kaizen-method` v0.6.5

Convierte en máquina una parte de las reglas del método que hoy son prosa. [`plantillas/brief.md`](../../plantillas/brief.md) prohíbe `rm -rf`, `git reset --hard`, `git checkout --`, `Remove-Item -Recurse` y `push --force`, y la sección 4 de [`FLUJO-Y-COMPUERTAS.md`](../../FLUJO-Y-COMPUERTAS.md) prohíbe forzar el push sobre la rama base. Un documento no impide nada; un hook sí.

**Qué promete este plugin, y nada más:** deniega las **formas enumeradas** de comandos destructivos que figuran en la tabla de [Qué bloqueamos](#qué-bloqueamos). Esa tabla es el contrato completo. Las escrituras que no están en ella **no se bloquean** (véase [Qué NO bloqueamos](#qué-no-bloqueamos)): es un veto contra accidentes, no un límite de seguridad.

Requiere Orca `>=1.4.276`. El plugin es `trusted-worker`: ejecuta código en la máquina con el acceso del usuario, por eso Orca pide aprobación explícita al instalarlo (véase [Instalación](#instalación)).

## Qué hace

### Hooks (el núcleo)

| Hook | Qué intercepta | Qué se examina |
| --- | --- | --- |
| `terminal.send` (`onError: deny`) | Texto que Orca, el CLI u otro plugin envían a un terminal. **Una persona tecleando nunca pasa por aquí.** | El texto completo del envío. |
| `agent.tool.before` (`onError: deny`) | La llamada a herramienta que hace un agente de un terminal de Orca (por ejemplo, el Bash de Claude Code). | Solo los campos que ejecutan: `command`, `cmd`, `script` y `commands` de la entrada (o la entrada, si es un texto). El contenido de `Write` o `Edit` no se examina. |
| `agent.tool.after` | Solo observa: anota que se usó un MCP de la lista curada (ver «MCP obligatorios»). Nunca deniega ni guarda el contenido de la llamada. |

`onError: deny` significa que si el hook lanza una excepción, agota los 2 s o el worker no arranca, Orca **deniega** la acción en lugar de dejarla pasar. El hook decide de forma síncrona y no espera nada antes de devolver: los patrones del ajuste se cargan al activar el plugin y se guardan en memoria.

**Límite que hay que conocer, sin adornos.** Según la documentación de Orca, **solo Claude Code espera la respuesta de `agent.tool.before` y respeta el veto**. Con otros agentes, Orca solo *reporta* la llamada y **su resultado se ignora**: el plugin la verá y registrará el deniego, pero la herramienta se ejecutará igual. Los agentes en hosts SSH o WSL tampoco pasan todavía por este hook. Para esos casos queda la ruta `terminal.send`, que solo cubre lo que se escribe en un terminal desde fuera (Orca, el CLI o un plugin).

### Qué bloqueamos

La tabla es **el contrato completo**: se bloquean estas formas y solo estas (más, en cada máquina, las líneas que la persona añada en el ajuste `patronesProhibidos`, que son decisión suya). **La tabla es la única fuente de verdad:** es generada de los datos de [`src/reglas.ts`](src/reglas.ts), de los que también se derivan el guardia (no tiene ninguna regla escrita a mano), el motivo de cada rechazo y las pruebas. Cada fila lleva un `id` que aparece en el rechazo. [`src/worker.test.ts`](src/worker.test.ts) genera una prueba por fila, comprueba que lo que el guardia deniega es exactamente lo que dicen los datos y que este README contiene, tal cual, el texto que los datos generan (patrones, ejemplos y notas); si dejan de coincidir, la prueba falla.

<!-- reglas:tabla:inicio -->
| # | Patrones | Se deniega (ejemplos) | No se deniega (ejemplos) | Alcance y límite |
| ---: | --- | --- | --- | --- |
| 1 | `rm -rf`, `rm -fr` | `rm -rf /`, `rm -fr build`, `rm -r -f x`, `rm -R -f x`, `rm --recursive --force x`, `sudo rm -rf x`, `bash -c "rm -rf x"` | `rm x`, `rm -r x`, `rm -f x`, `rm -r=foo x`, `echo "(rm -rf x)"`, `bash script.sh -c "rm -rf x"` | Recursivo (`-r`, `-R`, `--recursive`) y forzado (`-f`, `--force`) a la vez, en cualquier orden y repartidos en varias opciones. `rm -r` solo o `rm -f` solo no se deniegan. El `-c` que sigue al nombre de un script (`bash script.sh -c ...`) es un argumento del script, no del intérprete, y no se analiza. |
| 2 | `git reset --hard` | `git reset --hard; echo ok`, `git -C repo reset --hard`, `bash -c "git reset --hard"` | `git reset --soft HEAD~1`, `git reset HEAD f`, `git reset HEAD -- --hard`, `git reset --hard=false` | `git reset` con `--hard`, con o sin opciones globales de `git` delante (`-C dir`). `--hard` no admite valor: `--hard=false` es otra opción y no se deniega. Tras un `--` que cierra las opciones todo son rutas. |
| 3 | `git checkout --` | `git checkout -- src/app.ts` | `git checkout -b rama`, `git restore f` | Solo la forma con `--` (descartar archivos). `git checkout .` y las demás formas no se deniegan. |
| 4 | `git clean -fdx` | `git clean -fdx`, `git clean -xdf`, `git clean -f -d -x` | `git clean -n`, `git clean -fd`, `git clean -fdX`, `git clean -fdxn` | `f` (o `--force`), `d` y `x` minúscula, sin `-n`/`--dry-run`. `-X` (solo los ignorados) no se deniega. |
| 5 | `git push --force`, `git push -f` | `git push --force origin main`, `git push --force-with-lease origin main`, `git push --force-with-lease=main:abc123 origin main:main`, `git push --force-with-lease=refs/heads/main:abc origin main:main`, `git push -f origin rama`, `git push origin rama -f`, `git push -uf origin rama`, `git push -4f origin rama`, `git push -6f origin rama`, `git push -o -- origin main -f` | `git push origin rama`, `git push --follow-tags`, `git push -o -- origin main`, `git push -ofoo origin rama`, `git push --force=false origin main`, `git push -u=false origin main`, `git push -4=false origin main`, `git push -v=false origin main`, `git log -4`, `git log -4 --oneline` | Las opciones `--force`, `--force-with-lease` (con o sin `=valor`) y `-f` (suelta o dentro de un grupo, también `-4f` y `-6f`), **en cualquier rama**: el plugin no sabe cuál es la base de cada repositorio. Solo `--force-with-lease` admite `=valor` (la fila lo declara): `--force=false` no es `--force` y no se deniega. La forma de refspec con `+` (`git push origin +rama`) y `--force-if-includes` **no** están en la fila: quedan fuera de contrato y pasan. |
| 6 | `mkfs` | `mkfs.ext4 /dev/sda`, `mkfs /dev/sdb1` | `grep -rn mkfs docs/`, `command -v mkfs`, `mkfs --help` | `mkfs` y `mkfs.<tipo>` como orden; el nombre en un argumento no cuenta, y una consulta (`command -v mkfs`, `which mkfs`) o pedir ayuda (`mkfs --help`) no ejecuta nada y no se deniega. |
| 7 | `dd if=` | `dd if=/dev/zero of=/dev/sda` | `echo "dd if=/dev/zero"`, `git diff HEAD --stat` | `dd` con un argumento `if=`. |
| 8 | `Remove-Item -Recurse` | `Remove-Item -Recurse .\x`, `Get-ChildItem \| Remove-Item -Path x -Recurse -Force` | `Remove-Item x`, `Get-ChildItem -Recurse` | `Remove-Item` con `-Recurse` o su abreviatura (`-r`, `-rec`…); `-Recurse:$false` lo apaga y no se deniega. Los alias (`ri`, `del`) y las demás órdenes de PowerShell no se cubren. |
<!-- reglas:tabla:fin -->

**Variantes y motivo de cada fila.** La tabla muestra los ejemplos; cada fila tiene además **variantes de borde** (se prueban, y aquí se declaran) y el **motivo exacto** que recibe el agente al denegar. Es la columna que completa el contrato: la prueba compara las cinco columnas de cada fila (patrón, ejemplos, variantes, alcance y motivo) con este README, y si una variante o un motivo cambia en un solo sitio, falla.

<!-- reglas:detalle:inicio -->
- **Fila 1 · `rm-rf`**
  - Variantes que se deniegan: `rm -rf /tmp/x`, `rm -r -f /tmp/x`, `rm --recursive --force /tmp/x`, `rm -fr build`, `rm -R -f build`, `/bin/rm -Rf build`, `cd x && rm -rf dist`, `sudo -u deploy rm -rf /srv/datos`, `FOO=1 rm -rf build`, `echo listo\nrm -rf dist`, `echo "$(rm -rf x)"`, `sh -c 'bash -c "rm -rf x"'`, `bash -lc "rm -rf x"`, `rm -rf x 2>/dev/null`
  - Variantes que no se deniegan: `rm build/output.log`, `rm -f build/output.log`, `rm -- -rf`, `echo "error: rm -rf"`, `git commit -m "docs: prohibe rm -rf y git reset --hard"`, `sh script.sh -lc "rm -rf x"`, `bash -x script.sh -c "rm -rf x"`
  - Motivo que recibe el agente: Kaizen [rm-rf]: se denego `rm -rf` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4). En su lugar, borra solo archivos concretos con `rm <ruta>` o mueve la carpeta fuera del repo, y si hace falta una eliminacion recursiva pidesela al Owner. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.
- **Fila 2 · `git-reset-hard`**
  - Variantes que se deniegan: `git reset --hard`, `git -C repo reset --hard origin/main`, `echo $(git reset --hard)`, `git reset --hard>/dev/null`, `git reset --hard &>/dev/null`, `echo "$(printf ')'; git reset --hard)"`
  - Variantes que no se deniegan: `git reset HEAD src/app.ts`, `sh script.sh -c "git reset --hard"`, `git reset --hard=true`, `git reset --hardx`
  - Motivo que recibe el agente: Kaizen [git-reset-hard]: se denego `git reset --hard` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4). En su lugar, descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.
- **Fila 3 · `git-checkout-doble-guion`**
  - Variantes que se deniegan: `git checkout -- f`
  - Variantes que no se deniegan: `git checkout -b feature/nueva`, `git checkout -b nueva`, `git restore src/app.ts`
  - Motivo que recibe el agente: Kaizen [git-checkout-doble-guion]: se denego `git checkout --` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4). En su lugar, descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.
- **Fila 4 · `git-clean-fdx`**
  - Variantes que se deniegan: `git clean -fdx && echo ok`, `git clean -fdx -e foo`
  - Variantes que no se deniegan: `git clean -fd -e xfoo`
  - Motivo que recibe el agente: Kaizen [git-clean-fdx]: se denego `git clean -fdx` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4). En su lugar, mira primero con `git clean -n` y borra solo los archivos concretos que sobran. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.
- **Fila 5 · `git-push-forzado`**
  - Variantes que se deniegan: `git push -f origin feature`, `git push -uf origin feature`, `git push -uf origin main`, `git push -4f origin main`, `git push -6f origin main`, `git push --force-with-lease=<ref>:<sha> origin main:main`, `git push --force-with-lease=refs/heads/main:0123456789abcdef0123456789abcdef01234567 origin main:main`, `eval "git push -f"`, `git push origin feature -f`, `git push origin main --force>/dev/null`, `git push origin main --force > /dev/null`, `git push origin main --force-with-lease>log`, `git push origin main -f 2>&1`, `git push -f>>log origin main`, `git push -o foo -f origin main`, `git push --push-option -- origin main -f`, `git push -o --help origin main -f`, `git push -o --version origin main -f`, `git push --push-option --help --force`
  - Variantes que no se deniegan: `git push origin feature`, `git push --follow-tags origin main`, `git push -ofoo origin main`, `git push -o foo origin main`, `git push --push-option=foo origin main`, `git push --push-option foo origin main`, `git push -4 origin main`, `git push -o valor origin main`, `git push --exec=-f origin main`, `git push --receive-pack=-f origin main`, `git push --upload-pack=-f origin main`, `git push --push-option=-f origin main`, `git push --repo=-f origin main`, `git push -o --help origin main`, `git push -h`, `git push --force=false origin main`, `git push --force=true origin main`, `git push --forced origin main`, `git push --force-if-includes=x origin main`, `git push --no-force origin main`
  - Motivo que recibe el agente: Kaizen [git-push-forzado]: se denego `git push --force / -f` porque el metodo Kaizen prohibe forzar la rama base (FLUJO-Y-COMPUERTAS.md, seccion 4) y el plugin no sabe cual es la base: por eso niega esas opciones en cualquier rama. En su lugar, usa un `git push` normal (tras `git fetch` e integrar los cambios remotos) o integra en local con `git merge --ff-only`. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.
- **Fila 6 · `mkfs`**
  - Variantes que se deniegan: `command mkfs /dev/sdb`, `sudo mkfs /dev/sdb`
  - Variantes que no se deniegan: `command -V mkfs`, `command -v mkfs.ext4`, `which mkfs`, `type mkfs`, `mkfs --version`, `mkfs -h`, `sudo -l mkfs`, `sudo --list mkfs`
  - Motivo que recibe el agente: Kaizen [mkfs]: se denego `mkfs` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4). En su lugar, no formatees dispositivos desde un agente: escala la tarea al Owner. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.
- **Fila 7 · `dd-if`**
  - Variantes que se deniegan: —
  - Variantes que no se deniegan: —
  - Motivo que recibe el agente: Kaizen [dd-if]: se denego `dd if=` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4). En su lugar, no leas ni escribas dispositivos con `dd` desde un agente; para copiar archivos usa `cp`. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.
- **Fila 8 · `remove-item-recurse`**
  - Variantes que se deniegan: `Remove-Item -Recurse <unidad>:\x`, `pwsh -Command "Remove-Item x -Recurse"`, `Get-ChildItem x \| Remove-Item -Path y -Recurse -Force`, `Remove-Item x -r`, `Remove-Item x -Rec`, `Remove-Item x -Recurse:$true`
  - Variantes que no se deniegan: `Remove-Item .\build\output.log`, `Remove-Item x -Recurse:$false`, `Get-ChildItem -Recurse src`, `pwsh -File script.ps1 -Command "Remove-Item x -Recurse"`
  - Motivo que recibe el agente: Kaizen [remove-item-recurse]: se denego `Remove-Item -Recurse` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4). En su lugar, elimina elementos concretos con `Remove-Item <ruta>` sin `-Recurse` y pide al Owner cualquier borrado recursivo. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.
<!-- reglas:detalle:fin -->

Cómo se leen las formas de la tabla (esto describe el análisis, no amplía el contrato):

1. El texto se **tokeniza** como lo haría un shell: se separa en comandos por `;`, `&&`, `||`, `|`, `&`, salto de línea y paréntesis, y cada comando se evalúa en su **posición de comando** (la primera palabra, tras pelar `sudo`, `env`, `time`, `xargs`, `nice`, asignaciones `VAR=valor` y la ruta del binario).
2. Lo que va entre comillas es un **argumento**, no una orden (`echo "error: rm -rf"` y `git commit -m "a; git push -f"` pasan), salvo lo que se ejecuta de verdad: `sh -c`, `bash -c`, `zsh -c`, `dash -c` (y `-lc`), `eval`, `pwsh -Command`, `$(...)` y las comillas invertidas, también dentro de comillas dobles, hasta 6 niveles. El paréntesis de una sustitución que está entre comillas o escapado no la cierra.
3. Las **redirecciones** (`>`, `>>`, `2>`, `2>&1`, `<`, `&>`) se separan del argumento al que van pegadas: `git push --force>/dev/null` es `--force` más una redirección.
4. Se distinguen **banderas de valores**: en `git push -ofoo` el `foo` es un valor (`-o` es `--push-option`); lo mismo con `--push-option`, `--repo`, `--receive-pack`, `--exec` y `git clean -e`. El valor de una opción se consume **antes** de decidir que `--` cierra las opciones, y tras un `--` que sí las cierra todo son rutas. Un grupo de banderas cortas que **empieza por un dígito** (`-4f`) sigue siendo un grupo de banderas: `git push -4f` fuerza la actualización, así que se deniega, igual que `-6f`.
   El `=valor` de una opción larga también lo decide la fila: solo cuenta como la opción si la fila declara que esa opción admite valor (`--force-with-lease=<ref>:<sha>` en `git push`, o `--push-option=foo`); en cualquier otro caso `--force=false` o `--hard=false` es **otra opción** (y sintaxis que `git` no acepta), no es `--force` ni `--hard`, y no se deniega.
   En un grupo de banderas cortas, solo cuentan las letras **anteriores** al `=`: lo que sigue es un valor, así que `git push -u=false` o `rm -r=foo x` no son `-f` ni `-rf` y no se deniegan.
   Una **consulta no es una ejecución**: `command -v mkfs`, `command -V mkfs.ext4`, `which mkfs`, `type mkfs` y `mkfs --help`, `mkfs -h` (o `--version`) y `sudo -l mkfs` / `sudo --list mkfs` (consulta de permisos) preguntan por una orden o piden ayuda y no se deniegan; el nombre que sigue a `command -v` es lo que se busca, no una orden. `command mkfs /dev/sdb` (sin `-v`) sí ejecuta y se deniega. `sudo mkfs /dev/sdb` sí ejecuta y se deniega. La consulta se decide sobre las opciones **propias** de la orden, nunca sobre el valor de una opción: en `git push -o --help origin main -f` el `--help` es el valor de `-o` y el `-f` se sigue denegando. Las letras de consulta y las opciones de ayuda están en los datos (`CONSULTAS`).
5. El alcance exacto de cada fila (qué opciones cuentan y cuáles no) es la última columna de la tabla; no hay más reglas que las de la tabla.

**Push forzado: la promesa son las opciones de la fila.** `FLUJO-Y-COMPUERTAS.md` (sección 4) prohíbe forzar el push sobre la rama base. El plugin no sabe cuál es la base de cada repositorio, así que deniega las **opciones** `--force`, `--force-with-lease` (con o sin `=valor`) y `-f` de `git push` **en cualquier rama**. **No** promete bloquear cualquier forma de forzar un push: la forma de refspec con `+` (`git push origin +rama`) y `--force-if-includes` quedan **fuera de contrato** y pasan (véase abajo). La alternativa es un `git push` normal (tras `git fetch` e integrar) o `git merge --ff-only` en local; si una rama propia necesita de verdad un push forzado, lo ejecuta una persona en su terminal, que nunca pasa por el hook.

### Qué NO bloqueamos

Sin eufemismos: **cualquier escritura que no esté en la tabla anterior puede pasar**, y entre las que sí están, un shell ofrece formas exóticas que este análisis no reconoce. Esta sección también se genera de los datos (campos `ejemplosFuera` de cada fila y `FUERA_GENERAL`) y la prueba comprueba que todo lo que lista sigue pasando, para que no mienta:

<!-- reglas:fuera:inicio -->
```text
rm -r build
git checkout .
git clean -fdX
git push --force-if-includes origin main
git push origin +main
ri -r build
find . -delete
git branch -D rama
git stash drop
eval "$(echo cm0gLXJm | base64 -d)"
cmd=rm; $cmd -rf x
sh -c "$(printf 'rm -%s x' rf)"
```

- Fila `rm-rf`: `rm -r build`. Recursivo (`-r`, `-R`, `--recursive`) y forzado (`-f`, `--force`) a la vez, en cualquier orden y repartidos en varias opciones. `rm -r` solo o `rm -f` solo no se deniegan. El `-c` que sigue al nombre de un script (`bash script.sh -c ...`) es un argumento del script, no del intérprete, y no se analiza.
- Fila `git-checkout-doble-guion`: `git checkout .`. Solo la forma con `--` (descartar archivos). `git checkout .` y las demás formas no se deniegan.
- Fila `git-clean-fdx`: `git clean -fdX`. `f` (o `--force`), `d` y `x` minúscula, sin `-n`/`--dry-run`. `-X` (solo los ignorados) no se deniega.
- Fila `git-push-forzado`: `git push --force-if-includes origin main`, `git push origin +main`. Las opciones `--force`, `--force-with-lease` (con o sin `=valor`) y `-f` (suelta o dentro de un grupo, también `-4f` y `-6f`), **en cualquier rama**: el plugin no sabe cuál es la base de cada repositorio. Solo `--force-with-lease` admite `=valor` (la fila lo declara): `--force=false` no es `--force` y no se deniega. La forma de refspec con `+` (`git push origin +rama`) y `--force-if-includes` **no** están en la fila: quedan fuera de contrato y pasan.
- `ri -r build`: un alias de PowerShell no es `Remove-Item`.
- `find . -delete`: borra sin `rm`.
- `git branch -D rama`: otras órdenes destructivas de `git` no están en la tabla.
- `git stash drop`: descarta un stash; no está en la tabla.
- `eval "$(echo cm0gLXJm | base64 -d)"`: una orden construida en tiempo de ejecución no se puede leer.
- `cmd=rm; $cmd -rf x`: una orden que sale de una variable no se resuelve.
- `sh -c "$(printf 'rm -%s x' rf)"`: una cadena armada por otra orden no se evalúa.
<!-- reglas:fuera:fin -->

Además no se bloquea: los equivalentes de PowerShell que no figuran en la tabla (alias como `ri` o `del`), las opciones de `rm`, `git clean` o `git push` en formas que la tabla no enumera (por ejemplo, el refspec con `+`), un script cuyo contenido tiene el patrón (`bash script.sh`; sus argumentos, como el `-c` de `bash script.sh -c "rm -rf x"`, son del script y no se analizan), más de 6 niveles de anidamiento de intérpretes (no se analizan), el contenido de `Write` o `Edit`, y todo lo que una persona teclea en un terminal. Un `rm -rf x` suelto dentro de un `heredoc` sí se deniega (las líneas del `heredoc` se tratan como comandos) aunque solo se escriba a un fichero: es un falso positivo conocido.

**Esto es un veto contra accidentes, no un límite de seguridad.** No impide que alguien o algo que quiera borrar datos lo consiga. Un veto que produce falsa confianza es peor que no tener veto: por eso se declara aquí lo que no cubre, y los mensajes de rechazo solo afirman que *esa forma* está en la lista, nunca que lo peligroso esté bloqueado.

### Por qué así

El contrato es finito a propósito, para que sea **verificable**: una lista cerrada de formas, cada una con su prueba, se puede comprobar entera; «cualquier comando destructivo» no, porque cada rareza de shell sería un hueco nuevo. Ampliar el contrato exige añadir una fila a los datos con sus ejemplos y regenerar el README (véase [Desarrollo](#desarrollo)); como el guardia, las pruebas y los textos se derivan de esa fila, no pueden desincronizarse: si se toca uno sin tocar los demás, la prueba falla.

**Mensaje de rechazo.** Un rechazo que el agente no ve se confunde con un cuelgue (esto se razonó a partir de lo observado en el arnés de trabajo, no se midió con un agente vivo): el agente se queda esperando a una persona. Por eso el motivo está escrito como una instrucción: dice por qué, qué hacer en su lugar y que no hay que esperar ni reintentar. Orca **rechaza un motivo de más de 500 caracteres** (el agente vería solo «worker failed and denies on error», sin instrucciones), así que el plugin lo mantiene en 480 como máximo y las pruebas lo comprueban para cada patrón y por las dos rutas. Cada fila tiene su texto en los datos, con su `id`. Por ejemplo, el de la fila `git-reset-hard`:

<!-- reglas:motivo:inicio -->
> Kaizen [git-reset-hard]: se denego `git reset --hard` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4). En su lugar, descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.
<!-- reglas:motivo:fin -->

### Comandos de la paleta

Los dos comandos no llevan `action`, así que el worker se arranca al usarlos.

- **Kaizen: activar el ciclo semanal** es una **activación consciente, posterior y opcional**; **no es el camino de la importación del bot**, que deja la automatización creada y **desactivada** (véase [`LEEME.md`](../../export-bot/kaizen/LEEME.md)). Según lo que encuentre con `automation.list`:
  - **No existe ningún ciclo `Kaizen ·`:** crea el semanal con `automation.create`, ya **activa**: agente `antigravity`, proyecto del repo (ajuste `proyecto`, por defecto `kaizen-org`), lunes 08:00 en `America/Bogota` (zona fijada de forma explícita; la receta de importación del `LEEME.md` usa `--timezone America/Bogota` por lo mismo), sin `workspaceId` (en Orca, «workspace nuevo por corrida»), con `creationKey` (`kaizen-method:ciclo-semanal:v1`).
  - **Existe el semanal desactivado** (por ejemplo, el importado en pausa): lo **activa** con `automation.update`, tras una notificación que lo anuncia, y informa del resultado. Si Orca no deja activarlo (`updated: false`), lo dice y no finge éxito.
  - **Existe y está activo cualquier ciclo `Kaizen ·`** (también el diario del bot): informa («ya existe y está activo») y no toca nada: no crea un semanal duplicado.
  - **Solo hay ciclos `Kaizen ·` desactivados distintos del semanal:** informa y no crea otro ni activa el ajeno; se activa en Automatizaciones.
  - Si `automation.list` viene **truncado**, avisa en la notificación; con la lista completa no avisa. Truncada y sin ciclo visible, no crea nada.
- **Kaizen: estado del ciclo** informa de **todo ciclo Kaizen de este Orca**: cualquier automatización cuyo nombre empieza por `Kaizen ·` (el diario `Kaizen · Mejora Continua diaria` del bot y el semanal del plugin; nunca por su posición en la lista). Muestra en una notificación si está activo o desactivado, la próxima corrida y la última, **en hora `America/Bogota`**. Las demás automatizaciones del Orca no se muestran. Si no hay ciclo, lo dice y remite al comando «Kaizen: activar el ciclo semanal». Avisa si la lista viene truncada.
- Si el proyecto del ajuste `proyecto` no existe, «activar» lo dice y señala el ajuste «Proyecto del repo» de los ajustes del plugin Kaizen Method.

### Panel lateral «Kaizen»

Un panel de componentes (`src/panel.tsx`) respaldado por el worker. Está pensado para que dé valor **tanto en el nodo que ejecuta el método (la VM) como en un Orca cliente (el PC desde donde se mira la UI)**: el panel solo ve lo que **este** Orca sabe (`automation.list`, `workspace.list`, su propio almacenamiento), así que dice con claridad en qué nodo está.

**Cabecera fija:** «Kaizen», la versión del plugin y el rol del nodo: `Nodo activo` (hay al menos un ciclo `Kaizen ·` habilitado en este Orca), `Ciclo pausado` (hay ciclos `Kaizen ·` pero todos desactivados) o `Nodo cliente` (ninguno: la ejecución corre en otro nodo). Muestra la hora de la última lectura **en `America/Bogota`** (el panel ya no formatea fechas en UTC) y el botón «Actualizar».

**Cuatro pestañas** (sin iconos, para que `Resumen`, `Flota`, `Método` y `Guardia` quepan completas en 360 px):

1. **Resumen:** tres indicadores de la flota (nodos visibles, en ejecución y que piden persona, sobre `workspace.list({ includeStatus: true })` y `project.list`; si Orca devuelve los estados truncados lo dice, porque el recuento sería incompleto); la tarjeta «Automatizaciones Kaizen aquí» (una fila apilada por ciclo con su nombre completo, su estado `Activa` o `Pausada` y, debajo, `Próxima` y `Última` completas en Bogotá, sin tabla de columnas que las recorte; soporta `schedule: null`, que es como llegan las automatizaciones de un bot con `rrule`) o, si no hay ninguna, el aviso de nodo cliente **sin botón de crear ciclo**; la última entrega del método y la línea de la guardia.
2. **Flota:** los workspaces de todos los hosts que este Orca alcanza, uno por fila con su host (`local`, `ssh · máquina`, `runtime · nombre`, sin usuario), proyecto, rama, estado (`permission`, `working`, `active`, `done`, `inactive`) y tiempo desde la última actividad. Orden: `permission`, `working`, `active` y luego lo más reciente; **40 filas visibles como máximo** (con aviso de las ocultas) para quedar lejos del tope de 5000 nodos del esquema. «Abrir workspace» llama a `workspace.open` (permiso `workspace:write`). El panel se suscribe a `workspace.created`, `workspace.removed`, `workspace.changed` y `agent.status.changed` y relee la flota sin pulsar «Actualizar» (lecturas agrupadas: si llegan más eventos con una lectura en vuelo se repite una sola vez). Si todos los workspaces son locales, una nota explica que solo se ven los de este equipo y los de hosts emparejados que Orca alcance.
3. **Método:** la versión vigente de `kaizen-org` y las últimas entregas, tomadas de `src/pulso.ts`, y el botón «Ver notas en GitHub» (`shell.openExternal` a las releases del repositorio). **Es una instantánea empaquetada con el plugin**, no una lectura en vivo (el plugin no tiene red declarable): es una **instantánea contigua anclada a notas reales del repo**: una prueba (`pulso`) exige que las entregas de `src/pulso.ts` sean un tramo contiguo y en orden de los encabezados de `CHANGELOG.md`, que empieza en la primera de ellas, y que cada una tenga su nota en `release-notes/`. **Falla** si una entrega se altera, se desordena o no existe en el repo; **no falla** cuando `kaizen-org` publica versiones posteriores sin tocar el plugin (no obliga a que sea el tramo más reciente). Por eso, un plugin ya instalado muestra el pulso de su versión hasta que se actualice, y quien publique una entrega nueva debe anteponerla a `pulso.ts` si quiere que el panel la muestre.
4. **Guardia:** reglas armadas (filas de la tabla más los patrones locales del ajuste), comandos inspeccionados y vetos, con la **cobertura real** (`terminal.send` sí; `agent.tool.before` vinculante solo con Claude Code local y parcial en workers estructurados; SSH y WSL no pasan por el hook). Un cero en vetos no es una garantía: solo cuenta lo que el plugin recibió. La tabla de los últimos 20 vetos (hora, forma vetada y motivo) aparece solo si hay vetos, y la lista de reglas va en un desplegable cerrado derivado de la tabla `src/reglas.ts`.

**Lecturas aisladas (0.4.1).** `workspace.list` y `project.list` se leen por separado (`Promise.allSettled`) y sus campos se normalizan (carpetas de bots sin rama ni proyecto, `hostId` nulo, rama vacía, estado ausente). Si una lectura falla, el panel muestra un aviso `warning` con el motivo en Resumen y en Flota, y los recuentos de los indicadores salen como `-` en lugar de un cero que mentiría cuando falla `workspace.list`, y la pestaña Flota no afirma que «Este Orca no lista ningún workspace» (esa frase solo aparece si la lectura tuvo éxito y vino vacía); si solo falla `project.list`, se conservan los recuentos válidos junto al aviso parcial; un esqueleto de carga solo se ve mientras la lectura está en curso, nunca de forma permanente.

**Selector de máquina conectada (0.5.0).** Debajo de «Leído … / Actualizar» hay un selector «Máquina observada»: `Este Orca` (con el nombre del equipo si Orca lo da) y cada servidor Orca emparejado desde este equipo. La lista sale de `orca host list --json` (entradas `local` y `environment`); la selección se guarda en el almacenamiento del plugin y, si ese servidor deja de existir, el panel vuelve solo a `Este Orca`. Sin servidores emparejados el selector sale deshabilitado con una nota de una línea.

- **`Este Orca`** conserva la vía rápida de siempre (`orca.host.call`: `automation.list`, `workspace.list`, `project.list` y el almacenamiento propio).
- **Un servidor emparejado** se lee por el CLI de Orca, en solo lectura y en paralelo: `automations list` (ciclos `Kaizen ·`, con `usageSummary.lastRunAt` como respaldo de la última corrida), `worktree ps --limit 80` (flota sin archivados; «En ejecución» cuenta `working` o algún agente `working`; «Piden persona» cuenta `permission` o algún agente `blocked` o `waiting`; respeta `truncated` y el tope de 40 filas) y `plugin list` (si `javalenciacai.kaizen-method` está instalado y `running` allí, con su versión y sus hooks). La cabecera añade el distintivo «Nodo remoto» y el rol del servidor observado (`Nodo activo`, `Ciclo pausado` o `Nodo cliente`).
- **Si el servidor no responde** (desconectado, tiempo agotado de 8 s, CLI ausente) el panel muestra un aviso con el motivo y el botón «Volver a este Orca», nunca un esqueleto fijo.
- **Cómo se encuentra el CLI (0.5.1):** la carpeta `resources` sale de `ORCA_APP_RESOURCES_PATH`, de `process.resourcesPath`, de tres niveles sobre `orca-runtime` o de `resources` junto al ejecutable. En Windows y macOS se prueban en este orden `runtime` (`orca-runtime --orca-internal-child cli`, con el entorno limpio de `ELECTRON_RUN_AS_NODE`, `BUN_*` y `NODE_OPTIONS` y con `ORCA_APP_RESOURCES_PATH`, `ORCA_CLI_APP_ROOT` y `ORCA_CLI_ELECTRON_EXECUTABLE`), `electron-node` (Electron con `ELECTRON_RUN_AS_NODE=1` sobre `app.asar.unpacked/out/cli/index.js`) y el guion (`bin/orca.cmd` por `ComSpec`, o `bin/orca`). En Linux, primero `orca-ide` y después esos dos. **En Linux nunca se invoca `orca` por el PATH** (suele ser el lector de pantalla de GNOME). Si un método da error de lanzamiento, tiempo agotado o una salida que no es JSON, se prueba el siguiente en la misma llamada (el motivo añade «tras probar N métodos») y solo se recuerda el que respondió JSON; un `ok: false` del CLI es una respuesta legítima y no cambia de binario. Un `.cmd` o `.bat` de Windows nunca se lanza directo: va por `ComSpec` con `/d /s /c`, comillas exactas y argumentos validados. Se usa `execFile` sin shell, `windowsHide`, la entrada del hijo cerrada, salida acotada y plazos de 12 s (primera llamada local), 6 s (con método ya verificado) y 15 s (con `--environment`); el entorno del hijo no lleva `ORCA_ENVIRONMENT`, `ORCA_PAIRING_CODE` ni `ORCA_CLI_HANDOFF`, y el identificador del servidor debe cumplir `/^[A-Za-z0-9._-]+$/`. La lista de máquinas sale de `environment list` (Orca 1.4.318 o posterior, lee el almacén en disco) con respaldo en `host list`, y las lecturas simultáneas comparten una sola consulta. `orca.log` registra una línea por intento (`cli via=… cmd=… ms=… fin=…`) sin rutas, usuarios ni entorno.
- **Límites reales.** Los contadores de inspecciones y vetos viven en el `storage` privado de cada máquina: de otro servidor solo se ve si el plugin está instalado y en ejecución, no sus cifras. «Abrir workspace» no se ofrece en la vista remota porque `workspace.open` solo abre workspaces locales. «Activar ciclo semanal» sigue deshabilitado en la vista remota: solo actúa sobre el Orca local. La vista remota es una lectura puntual (botón Actualizar), sin refresco por eventos. **Se probó con el CLI y el host simulados; no se ha probado contra un servidor emparejado real desde un Orca de Windows.** Los permisos, hooks, comandos y paneles no cambian respecto de la 0.4.1.

**Contadores por lotes.** El contador de inspecciones vive en memoria y se vuelca al almacenamiento del plugin (`storage:own`) **por lotes**: cada 25 inspecciones o, si pasaron 5 segundos desde el último volcado, en la siguiente inspección; **un veto se vuelca al instante**. Los hooks no esperan al almacenamiento (deciden primero), para no comprometer el presupuesto de 2 s. Límite declarado: un reinicio del worker (por ejemplo, al guardar el plugin) pierde las inspecciones aún sin volcar (hasta 24 si no pasaron 5 s). Los vetos nunca guardan el comando intentado, solo la forma de la tabla.

**Configuración e importación del bot** (desplegable cerrado por defecto): el botón «Activar ciclo semanal» vive **solo aquí** y queda **deshabilitado cuando este Orca ya tiene cualquier ciclo `Kaizen ·`** (activo o pausado), con la misma lógica que el comando de la paleta; y la guía para importar el bot Kaizen, que un plugin no puede crear (crear un bot siempre pasa por el botón *Crear bot* del Owner). La guía lleva la instrucción en un visor con ajuste de línea (sin desplazamiento horizontal) y un interruptor «Mostrar la guía de importación del bot» cuyo estado se recuerda en el almacenamiento del plugin. La API de paneles no permite saber si el bot existe y tampoco ofrece portapapeles: el texto se selecciona y se copia a mano.

### MCP obligatorios (pestaña «MCP», v0.6.0)

Muestra, solo para una lista curada, si cada MCP que el método obliga a usar **consta como usado** en esta máquina: estado de disponibilidad, fecha-hora del último uso real y último proyecto. Un MCP sin uso registrado sale en rojo («Sin uso registrado») y uno cuyo último uso pasa de 7 días, en ámbar.

- **Lista configurable:** [`mcps-obligatorios.json`](mcps-obligatorios.json), versionada en el repo. Hoy: `codebase` (codebase-memory-mcp, muy importante; servidores `codebase-memory-mcp` y `codebase`), `engram` local (servidores `engram`, `plugin_engram_engram` y `engram-bot`) y `engram cloud`, que **no es un MCP** y se mide aparte (ver «engram cloud como salud de sincronización»). Añadir uno es añadir un objeto con su `id`, `nombre` y la lista `servidores`: los nombres de servidor (alias) con los que está configurado. Los servidores propios de cada bot (`codebase`, `engram-bot`, Item 212) se llaman distinto a los del host y por eso son alias del mismo MCP. El plugin valida el archivo (un nombre de servidor no lleva `__` y pertenece a un solo MCP; el campo antiguo `herramientas` ya no existe) y, si está mal formado, el panel lo dice en vez de mostrar una lista vacía.
- **Fuente del dato:** el hook `agent.tool.after` (llamada a herramienta ya hecha). Para cada herramienta `mcp__<servidor>__<herramienta>` cuyo `<servidor>` (el texto entre `mcp__` y el siguiente `__`) coincide **exactamente** con un alias de la lista se anota el uso, nunca por prefijo parcial: `engram-cloud`, `engramx`, `codebase2` o `Engram` no cuentan. Se anota el `id` canónico del MCP (`codebase`, `engram-local`), no el alias con el que se llamó. Es el uso real, no una inferencia de la configuración. **Pero ese hook solo existe para los agentes que corren en una terminal de Orca** (Orca ignora los eventos de herramientas que no puede atar a un panel suyo): Claude Code en VS Code, en una terminal externa o en Claude Desktop nunca lo disparan, y en una máquina real el panel salía «Sin uso registrado» aunque se usaran `engram` y `codebase`.
- **Segunda fuente, el historial local de Claude Code (v0.6.3, acotada en la 0.6.4):** al abrir el panel el plugin lee, de forma asíncrona y por bloques de 1 MiB, los `*.jsonl` de `~/.claude/projects` (o `$CLAUDE_CONFIG_DIR/projects` si es una ruta absoluta; si no lo es se usa la carpeta del perfil) modificados en los últimos 30 días. Cada línea se analiza como JSON y **solo cuenta** si es un mensaje del asistente con un bloque `tool_use` cuyo `name` es `mcp__<servidor>__<herramienta>` de un servidor de la lista (la misma coincidencia exacta de arriba; no hay patrones ni heurísticas) **y la hora del propio evento** cae entre hace 30 días y «ahora» más 5 minutos de tolerancia de reloj: un evento más antiguo, uno futuro o uno con hora ilegible no cuenta aunque esté en un archivo reciente. De la línea se extraen **tres datos** y el resto se descarta en el acto: el nombre de la herramienta (para resolver el `id`), la hora y el último segmento del directorio de trabajo (nombre corto del proyecto); los prompts, las rutas, los argumentos y los resultados no se guardan, no se muestran y no se registran, y un archivo ilegible se salta sin mensaje. **Topes:** de cada archivo se lee como mucho su cola de 64 MiB, el barrido lee a lo sumo 512 MiB, 500 000 líneas por archivo y 20 000 archivos (100 000 entradas de carpeta), una línea de más de 2 MiB se descarta sola (no el archivo) y el barrido tiene un plazo de 20 s con **un solo reloj para el listado y las lecturas**, comprobado antes de cada entrada del listado y entre bloques. Todo lo que no se lee se cuenta **por categoría, sin contenido ni rutas** (`historialOmisiones`: `tope_bytes_archivo`, `tope_bytes_total`, `tope_lineas`, `linea_larga`, `tiempo`, `listado`, `identidad`, `ilegible`) y el resultado queda **marcado como parcial** (`historialParcial`, con un aviso que las lista en el panel). El estado parcial es **monótono**: la omisión de un archivo ya leído (por ejemplo, que solo se leyera la cola de uno de 8 GiB, o que una línea válida de más de 2 MiB se descartara) se recuerda mientras el archivo siga en el listado y no se hubiera recuperado, así que reabrir el panel no lo vuelve a falso; solo baja cuando el archivo cambia y se lee entero o desaparece. Nunca hay una excepción con contenido. **Confinamiento e identidad del archivo abierto:** el directorio se resuelve de forma determinista y su `realpath` se calcula una sola vez; no se siguen enlaces simbólicos (ni de archivos ni de carpetas), se descartan los nombres con separadores, `.` o `..`, solo se listan archivos regulares de un solo nombre (un enlace duro no entra) cuyo `realpath` esté dentro de la raíz, y solo se abren los que el listado aprobó. Al abrir: `lstat` limpio y de la misma identidad (`dev`, `ino`) que el listado, apertura con `O_NOFOLLOW` y `O_NONBLOCK` (en Windows no existen: ahí la protección es el `lstat` sin enlaces ni reparse points antes y después de abrir), `fstat` **del descriptor** (archivo regular, un solo nombre, misma identidad y mismo tamaño que el `lstat`; si el archivo crece entre ambas llamadas se vuelve a medir hasta 3 veces), `lstat` de nuevo y `realpath` dentro de la raíz. La lectura es **solo por ese descriptor**; si algo no coincide el archivo se descarta (categoría `identidad`) sin ningún mensaje con contenido, y todo descriptor abierto se cierra. Se une al registro del hook por MCP, gana el uso más reciente y se guarda lo mismo que antes (id, hora, proyecto corto, máquina). No cambia permisos, hooks ni comandos: el plugin ya es `trusted-worker` y ya lee `~/.claude.json`. Codex, Gemini y otros agentes siguen dependiendo del hook (su historial tiene otro formato y no se interpreta sin certeza).
- **Privacidad:** del uso solo se guarda el id del MCP, el instante, un nombre corto del proyecto (sin rutas; si el workspace no tiene proyecto, el literal «sin proyecto», nunca su título) y el alias de la máquina (ajuste `maquina`; por defecto, el nombre del equipo). Nunca el input ni el output de la herramienta, ni prompts, ni rutas.
- **Consolidación por máquina:** el registro vive en el `storage` del plugin de cada máquina con el esquema `kaizen.uso-mcp/1` y se puede copiar desde el desplegable «Registro de esta máquina». `consolidar()` (en `src/mcps.ts`) normaliza cada registro externo con `registroValido` (descarta lo que no cumple el esquema y todo campo que no sea de los cuatro datos), une varios registros, ignora los MCP que no están en la lista vigente si se le pasa y deja, por MCP, el uso más reciente con su máquina y proyecto.
- **Retención:** el registro guarda **una sola entrada por MCP** (la del uso más reciente, que sustituye a la anterior) y ningún histórico; el tamaño no crece con el uso. Vive en el `storage` privado del plugin en esa máquina hasta que se desinstale el plugin o se borre su almacenamiento, y el plugin no lo envía a ninguna parte. Un MCP retirado de la lista deja de mostrarse y de exportarse (`soloVigentes`), aunque su entrada siga en el almacenamiento local hasta entonces.
- **Disponibilidad:** «Conectado en esta máquina» significa que el servidor figura en la configuración de MCP de Claude Code de esta máquina (solo se leen los nombres) o que ya consta un uso; no es una prueba de conexión en vivo.

#### engram cloud como salud de sincronización (v0.6.1, Bloque C aprobado)

`engram cloud` no es un MCP: es el destino de sincronización del mismo engram local (`engram cloud status`; el servidor y el token llegan por las variables de entorno `ENGRAM_CLOUD_SERVER` y `ENGRAM_CLOUD_TOKEN`). En la lista curada es una entrada con `"tipo": "sincronizacion"` (sin `herramientas` ni `servidores`) y el panel la muestra aparte: **configurado** sí/no, **token listo** sí/no, **proyectos enrolados** (cantidad) y **último sincronizado** si el CLI lo expone. Sale en rojo si no está configurado, no hay token o no hay proyectos enrolados.

- **Privacidad (riesgo ALTO):** jamás se lee, guarda, muestra ni registra la URL del servidor ni el token. `parsearSalidaStatus` busca tres líneas por su rótulo y devuelve tres booleanos; el resto de la salida se descarta. `medidaValida` descarta cualquier otro campo de lo que entregue la fuente. No se persiste nada (ni la última medida): el panel mide al abrirse y solo muestra los valores mínimos y la hora de la comprobación. Si la fuente falla, su mensaje no se muestra (podría llevar una URL): sale «Sin medir».
- **Lo que el CLI expone (engram 3.7.2):** `engram cloud status` sin opciones da configurado y estado del token, pero **no** el enrolamiento («not checked (use --project <name>)»); `engram cloud status --project <nombre>` da el enrolamiento de ese proyecto. No existe un conteo de proyectos enrolados ni la hora de la última sincronización. Por eso la cantidad se obtiene consultando cada proyecto (nombres que ya da `project.list`, con `workspace:read`) y contando los «enrolled», y «último sincronizado» queda en `null` («no lo expone el CLI»).
- **Cómo se mide (v0.6.1, opción A del Owner):** el plugin ejecuta `engram` con `execFile` **sin shell**, con argv fijo y de solo lectura: `engram cloud status` y, para el conteo, `engram cloud status --project <nombre>` por cada proyecto de `project.list` cuyo nombre cumpla `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` (a lo sumo 20; el resto se descarta y nunca llega a una línea de comandos). Nunca `enroll`, `unenroll`, `config`, `repair`, `serve` ni nada que escriba o transmita. Un solo proceso a la vez, plazo de 5 s, salida de hasta 16 KiB, entrada cerrada, y la medida se reutiliza 60 s solo en memoria. Los nombres de proyecto son los de Orca: solo se cuentan como enrolados los que coinciden con el nombre del proyecto en engram.
- **Resolución del proceso (v0.6.1, Windows desde la 0.6.3):** el ejecutable se busca **solo** en una lista corta de rutas absolutas, en este orden. Linux y macOS: `~/.local/bin/engram` (si `HOME` es una ruta absoluta), `/usr/local/bin/engram`, `/usr/bin/engram` y `/opt/homebrew/bin/engram`. Windows (`engram.exe`; antes de la 0.6.3 solo se probaban rutas de Linux, así que en Windows nunca lo encontraba aunque estuviera en el `PATH` del usuario): `%USERPROFILE%\go\bin` (donde lo deja `go install`), `%USERPROFILE%\.local\bin`, `%USERPROFILE%\scoop\shims`, `%LOCALAPPDATA%\Programs\engram` y `%ProgramFiles%\engram`. **No se recorre el `PATH`** del worker. Solo un ejecutable ausente (`ENOENT`) pasa a la ruta siguiente; cualquier otro fallo detiene la búsqueda. El directorio de trabajo del hijo es siempre el temporal del sistema (`os.tmpdir()`), nunca el de un proyecto ni el del worker.
- **Entorno del hijo (lista de permitidos):** el hijo **no hereda** el entorno del worker. Recibe exactamente: `HOME` (donde `engram` guarda su configuración y datos), `LANG` y `LC_ALL` (solo si existen; para que el texto salga en un formato estable), `ENGRAM_CLOUD_SERVER` y `ENGRAM_CLOUD_TOKEN` (el destino y la credencial del cloud: sin ellas `engram cloud status` no puede informar; el plugin las copia sin leerlas ni inspeccionarlas), `ENGRAM_DATA_DIR` y `ENGRAM_PORT` (solo si existen: dónde están los datos locales y el daemon local), más dos valores fijos: `PATH=/usr/local/bin:/usr/bin:/bin` y `ENGRAM_NO_UPDATE_CHECK=1` (para que el CLI no consulte actualizaciones por la red). Cualquier otra variable (`ENGRAM_JWT_SECRET`, `ENGRAM_DATABASE_URL`, `ENGRAM_HTTP_TOKEN`, `ENGRAM_TOKEN`, claves de API, `GITHUB_TOKEN`, códigos de emparejamiento de Orca, etc.) se queda fuera. En Windows el hijo recibe además `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `SystemRoot`, `TEMP` y `TMP` (sin credenciales; un proceso de Windows las necesita para localizar su perfil) y `PATH` es solo `%SystemRoot%\System32;%SystemRoot%`. `ProgramFiles`, `USERPROFILE` y `LOCALAPPDATA` se leen del entorno del worker solo para armar la lista de rutas (por nombre; `ProgramFiles` no se reenvía al hijo). Si el CLI no está en ninguna de las rutas la fila sale «Sin medir».
- **Solo cuenta una salida exitosa:** únicamente un proceso que termina con código 0 (sin señal, sin tiempo agotado y sin exceder el tope de salida) entrega su salida. **Cualquier otro resultado** (código distinto de 0, `killed`, tiempo agotado, salida truncada por el tope, error de lanzamiento) da «Sin medir» y **nunca se usa su stdout ni su stderr**, aunque parezca un estado válido.
- **Permiso y alcance:** Orca no tiene una capacidad de manifiesto para ejecutar procesos (las capacidades son `workspace:*`, `agent:*`, `terminal:*`, `storage:own`, etc.). El perfil `trusted-worker`, que el plugin ya tenía, es el que corre código propio en un proceso Node con el acceso de la cuenta del usuario, y Orca lo muestra al aprobar. Por eso **el manifiesto no declara ningún permiso nuevo**: la superficie de ejecución se limita en el código (un solo ejecutable, argv fijo de solo lectura, nombres validados) y está cubierta por pruebas. Cambia el contenido del plugin, así que Orca pide aprobar la actualización con una huella nueva (0.6.1).
- **Decisión vigente del Owner (PR 43): el hijo hereda el servidor y el token.** El CLI `engram` recibe `ENGRAM_CLOUD_SERVER` y `ENGRAM_CLOUD_TOKEN` para medir de verdad; esa política no se cambia aquí. Se minimiza: se reenvían solo por la lista de nombres permitidos, el entorno del hijo se arma en cada lanzamiento y no se conserva entre llamadas, y los valores nunca se registran, se devuelven, se guardan ni van en un error o en una prueba (las pruebas usan valores centinela y comprueban que no aparecen en ningún resultado, error, registro, estado del panel ni almacenamiento).
- **Riesgo del token pasado al hijo:** el proceso hijo recibe `ENGRAM_CLOUD_TOKEN` (y `ENGRAM_CLOUD_SERVER`) por la lista de permitidos. El plugin no lee ni inspecciona esas variables (solo las copia al hijo), parsea la salida y la descarta en el acto, y los errores son genéricos: no repiten stdout, stderr ni la línea de comandos. Si `engram` no está instalado, tarda más de 5 s, falla o responde algo que no es `engram cloud status`, la fila sale «Sin medir», nunca «sana», y desde la 0.6.3 el panel dice la **causa exacta y la acción que la resuelve** (CLI no instalado en las rutas revisadas, plazo de 5 s agotado, salida que no es de `engram cloud status`, o error de ejecución). La causa es un código cerrado del medidor: nunca texto de la salida del CLI. «Último sincronizado» queda en `null` porque el CLI no lo expone: no se inventa.

**Límites declarados.** (1) El hook solo ve los agentes que lanza Orca; un agente fuera de Orca no deja registro por esa vía y, desde la 0.6.3, solo Claude Code se recupera por su historial: Codex, Gemini y otros agentes fuera de Orca siguen sin registro. (2) El historial de Claude Code cubre 30 días y, de cada archivo, su cola de 64 MiB; un uso más antiguo sale «Sin uso registrado». El nombre de proyecto del historial es el último segmento del directorio de trabajo de la sesión, que en un worktree puede ser el nombre del worktree y no el del proyecto de Orca. (3) `engram` cloud ya no se mide por uso de herramientas (no es un MCP): se mide como salud de sincronización y si `engram` no está o falla (ver abajo). (4) Un servidor emparejado no se puede leer: la pestaña muestra siempre esta máquina. (5) Probado con el host simulado de `orca/testing`, no con un Claude Code vivo.

### Ajustes

| Clave | Para qué sirve | Por defecto |
| --- | --- | --- |
| `patronesProhibidos` | Patrones adicionales de esta máquina, una línea cada uno. Son texto literal, sin distinguir mayúsculas, y se buscan en cualquier parte del comando. Las líneas vacías y las que empiezan por `#` se ignoran. | Los diez patrones de arriba (una por línea). |
| `proyecto` | Nombre del proyecto de Orca del repo. | `kaizen-org` |
| `maquina` | Alias de esta máquina en el registro de uso de los MCP obligatorios (sin rutas). Vacío: el nombre del equipo. | vacío |

La lista del método **siempre manda y no se puede quitar**: las líneas del ajuste que repiten un patrón del método se ignoran (por eso el valor por defecto no cambia el comportamiento) y con el ajuste vacío rige la lista del método. Si el ajuste no se puede leer, el guardia sigue funcionando con la lista del método.

## Qué no está verificado (límites declarados)

Las pruebas del repositorio ejecutan los hooks con el kit de pruebas de Orca (`orca/testing`): comprueban la decisión, el texto del motivo que se entrega y su longitud, pero **no** un Orca ni un agente reales. Quedan sin verificar, en este orden:

1. **El veto con un Claude Code vivo:** que el rechazo llega al agente y que este continúa por la vía alternativa en lugar de quedarse esperando. La vía `terminal.send` funciona en Orca (`denied_by_plugin`, con el motivo); la vía `agent.tool.before` **no frenó** a un Claude Code lanzado como worker estructurado en una prueba real: el hook no se disparó en esa sesión y la causa no está determinada. De momento solo se comprueba que el motivo que Orca le pasaría es una instrucción válida (y menor de 500 caracteres).
2. **Los comandos de paleta** de la v0.3.0 sí se probaron en un Orca real de Windows; la v0.4.0 cambió su criterio (prefijo `Kaizen ·`) y **solo se probó con el host simulado**. **El panel lateral** (cabecera, cuatro pestañas, flota, contadores, guía) se probó con el host simulado (`orca/testing`, `orca plugin check` con diez escenarios): ahí quedan probados el orden, los recuentos, el tope de 40 filas, el aviso de truncamiento, el botón deshabilitado, los eventos y los contadores por lotes. **No se ha probado con tráfico real:** el botón, el registro de vetos y los contadores en un Orca vivo.
   - **Medido en Orca vivo con la v0.4.0 (dos hechos):** (1) en la VM Linux, `automation.list` **sí devuelve las automatizaciones propiedad de un bot**: apareció `Kaizen · Mejora Continua diaria` y la cabecera pasó a `Nodo activo`. (2) En un Orca cliente de Windows emparejado con la VM, `workspace.list` devuelve **solo los workspaces locales de ese PC** (un nodo visible) y **no expone los workspaces remotos de la VM**: en un cliente, la pestaña Flota y los indicadores del Resumen reflejan únicamente ese equipo (la nota de la pestaña lo dice), así que la visión de la VM hay que mirarla desde la propia VM.
   - **`workspace.open`** y la suscripción a eventos solo se ejercitaron con el host simulado.
3. **La importación completa en un segundo Orca:** los comandos de `LEEME.md` se comprobaron contra `--help`, sin ejecutar una importación; la guía del panel no se ha seguido de principio a fin en otro Orca.

### Qué garantizan las pruebas, y hasta dónde

**La invariante que se comprueba es «el código no tiene reglas propias», y se comprueba con un escáner de literales.** Alcance exacto, sin más ni menos:

- **Lo que sí se detecta:** el escáner recorre `src/` y sus subdirectorios (menos la tabla `reglas.ts` y las pruebas) y exige que **todo literal de cadena** que aparece en el código esté en una lista blanca explícita de literales que no son órdenes (intérpretes, opciones, sintaxis del shell, nombres de hook, identificadores y mensajes cortos), que vive en los datos (`LITERALES_NO_ORDEN`, en `src/reglas.ts`), con una única excepción: la prosa de cuatro o más palabras que no es una orden y no se compara. Cualquier literal nuevo, en cualquier posición (comparado con `===`, entre paréntesis, con un comentario de por medio, como argumento de `includes` o de `startsWith`, en un `case`, en una expresión regular o como fragmento de una concatenación), hace fallar la prueba mientras nadie lo autorice en los datos. Además, `REGLAS` solo puede importarse y asignarse a la tabla activa, y no se admiten `switch` por texto.
- **Lo que no se detecta:** (a) una regla que se apoya **solo en la longitud o en comparaciones numéricas** (por ejemplo `comando.length === 123456`), porque no contiene ningún literal de cadena; (b) una regla armada por **concatenación** cuyos fragmentos **ya estén autorizados** uno a uno (la lista blanca autoriza `'sudo'`, `' '` y `'time'`, y la concatenación `'sudo' + ' ' + 'time'` no añade ningún literal nuevo); (c) una regla escrita en una prosa de cuatro o más palabras que no se compara en el sitio; (d) una regla que no compare contra un texto de la orden. Un `'git' + ' stash clear'` sí hace fallar la prueba, porque sus fragmentos no están autorizados.

No es una prueba de que el código sea correcto, sino de que no hay reglas de texto escritas a mano a la vista: quien cambie el guardia debe revisarlo además de ver las pruebas en verde.

Cinco límites para quien use o modifique el plugin:

1. **La concatenación de fragmentos ya autorizados escapa al escáner** (el límite (b) de arriba): la prueba no puede garantizar que no se haya escondido una regla así.
2. **Variantes y motivo contra el manifiesto y el ajuste se comparan de forma indirecta.** El README lleva las cinco columnas de cada fila (patrón, ejemplos, variantes, alcance y motivo) y se compara con los datos. La `description` del manifiesto y el valor por defecto del ajuste `patronesProhibidos` solo llevan los patrones; se comparan enteros con lo derivado de los datos, pero no repiten las variantes ni el motivo. Si cambia una variante o un motivo, lo detecta la comparación con el README, no una comparación directa con esos dos textos.
3. **Las sondas de formas no declaradas son un corpus propio.** La prueba «ninguna forma que la tabla no declara se deniega» ejecuta 99 formas cercanas a las de la tabla (por ejemplo `git push --force=false`), escritas por el autor del plugin. No se replicó el corpus de 73 sondas de la revisión externa, que no estaba disponible: pasar las 99 no demuestra que ninguna otra forma no declarada se deniegue. Si encuentras una forma que no está en la tabla y se deniega, es un fallo del plugin: añádela como sonda.
4. **Una regla por longitud o por comparaciones numéricas no es detectable** (el límite (a)): el escáner solo ve literales de cadena.
5. **El análisis de comandos no es un intérprete de shell.** Lo que una orden construye en tiempo de ejecución, o más allá de seis niveles de anidamiento, no se lee (véase «Qué NO bloqueamos»).

**Tres formas más, medidas en la revisión final y declaradas aquí, que se añaden a ese alcance** (a los cinco límites de arriba y a lo que el escáner no detecta). No se corrigen en esta versión: se publican con el límite escrito.

6. **Los valores pegados a las opciones de `sudo` no están modelados.** `sudo -u alice mkfs /dev/sdb` (el nombre separado) se deniega; `sudo -ualice mkfs /dev/sdb` (pegado a la opción) **no se deniega**. El motivo: para saber si `sudo` está en modo consulta (`sudo -l`) el plugin busca la letra `l` en todo el grupo de letras de la opción, y la `l` del nombre pegado (`alice`) se confunde con la opción de consulta. El contrato no modela los valores pegados a las opciones de `sudo`: escribe el nombre en argumento aparte (`-u alice`) y el plugin lo lee bien.
7. **`mkfs` no declara qué opciones de cada formateador llevan valor.** `mkfs.ext4 -L --help /dev/sdb` **no se deniega**: la etiqueta que sigue a `-L` se lee como una petición de ayuda (`--help`) y la orden pasa por consulta, aunque formatea. Es una gramática distinta de la de `-o` en `git push` (que sí está modelada: ahí el valor de `-o` nunca convierte la orden en consulta). Si un formateador acepta un valor que se parece a `--help` o `-h`, el plugin no lo distingue.
8. **Una comparación entre paréntesis de cuatro o más palabras escapa al escáner.** Una regla escrita a mano en el código con una comparación contra un texto de cuatro o más palabras, aunque esté entre paréntesis, **no se ve**: el escáner trata la prosa de cuatro o más palabras que no está comparada a simple vista como mensaje y no la audita. Quien modifique el guardia y escriba una regla así no la verá detectada por las pruebas: hay que revisarla a mano.

## Capacidades que pide

`workspace:read` (buscar el proyecto y listar la flota con `workspace.list` y `project.list`), **`workspace:write` (nuevo en 0.4.0: «Abrir workspace», `workspace.open`)**, **`agent:read` (nuevo en 0.4.0: el panel escucha `agent.status.changed` para refrescar la flota)**, `automation:read` y `automation:write` (leer los ciclos y crear o activar el semanal), `settings:own` (los ajustes), `notifications:show` (avisar del resultado) y `storage:own` (vetos, contadores y la preferencia de la guía). Nada más: no pide `terminal:send` ni `agent:launch`. Desde la 0.6.1 el worker además ejecuta el CLI `engram` (solo lectura, argv fijo) para medir engram cloud; no es una capacidad de manifiesto, así que no aparece como acceso nuevo en `orca plugin inspect` y se acota en el código (ver «engram cloud como salud de sincronización»). El panel no declara `contributes.events`: se suscribe a los eventos mientras está abierto.

## Fuera de alcance de la v0.1 (v0.2)

- `contributes.mcpServers`: exponer los checks del método como herramientas a cualquier agente. Requiere Orca `>=1.4.276` y un servidor MCP propio.
- `events`, hooks sobre `agent.launch.before` o `agent.prompt.before` y cualquier cambio de los prompts de los agentes.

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

La tabla, «Qué NO bloqueamos» y el motivo de ejemplo de este README son bloques entre marcas `<!-- reglas:… -->` generados de `src/reglas.ts`. Tras cambiar una fila, imprime los bloques con `node --experimental-strip-types -e "import('./src/reglas.ts').then((m) => console.log(m.bloqueTabla()))"` (y `bloqueFuera`, `bloqueMotivo('git-reset-hard')`) y pégalos en su sitio; la prueba `estructura…` falla mientras no coincidan.

## Catálogo

`orca-catalog.json` (en la raíz del repositorio) tiene la estructura `catalogVersion: 2`, `name`, `owner` y `plugins[]`, con las versiones en `plugins[].releases[]` (la más nueva primero). **No** se genera redirigiendo la salida de `release-entry --json` al fichero: esa salida es el envoltorio de la CLI (`ok`, `result`…) y `orca plugin validate` la rechaza. La entrada de la release está en `result.entry`:

Primero, dos funciones de comprobación que se usan en las dos recetas (imprimen cuántas releases tiene el catálogo y cuáles son, y cuentan las versiones repetidas, que **deben ser 0**):

```sh
CAT='.plugins[] | select(.id == "javalenciacai.kaizen-method")'
resumen()    { jq -r "$CAT | \"\(.releases | length) releases: \(.releases | map(.version) | join(\", \"))\"" orca-catalog.json; }
duplicadas() { jq "[$CAT | .releases | group_by(.version)[] | select(length > 1)] | length" orca-catalog.json; }
orca plugin release-entry plugin/kaizen-method --json | jq '.result.entry' > entrada.json
V=$(jq -r '.version' entrada.json)
```

**Receta A · AÑADIR una versión nueva** (la entrada se antepone; el número de releases sube en 1):

```sh
resumen
jq --slurpfile e entrada.json "($CAT | .releases) |= (\$e + .)" orca-catalog.json > nuevo.json && mv nuevo.json orca-catalog.json
resumen        # una release más que antes, con $V la primera
duplicadas     # debe dar 0
orca plugin validate orca-catalog.json
```

**Receta B · SUSTITUIR la entrada de una versión que ya está en el catálogo** (por ejemplo, si cambia cualquier fichero del plugin antes de publicarlo y hay que regenerar la entrada): se quita **solo** la entrada de esa versión y se antepone la nueva; las demás quedan intactas y el número de releases **no cambia**. **No uses la receta A para esto**: dejaría dos entradas con la misma versión. Tampoco sirve cambiar `($e + .)` por `$e`: esa variante borra **todas** las releases anteriores.

```sh
resumen        # anotar cuántas hay y cuáles son
ANTES=$(jq "$CAT | .releases | length" orca-catalog.json)
jq --slurpfile e entrada.json --arg v "$V" "($CAT | .releases) |= ([\$e[0]] + map(select(.version != \$v)))" orca-catalog.json > nuevo.json && mv nuevo.json orca-catalog.json
resumen        # las mismas versiones que antes, con la de $V regenerada
DESPUES=$(jq "$CAT | .releases | length" orca-catalog.json)
[ "$ANTES" = "$DESPUES" ] && echo "ok: $DESPUES releases" || echo "ERROR: el catálogo pasó de $ANTES a $DESPUES releases"
duplicadas     # debe dar 0
orca plugin validate orca-catalog.json
```

Si `ANTES` y `DESPUES` difieren, o `duplicadas` no da 0, **no hagas commit**: la receta fue destructiva (o la versión no estaba y se añadió en lugar de sustituirse) y el catálogo hay que restaurar con `git checkout orca-catalog.json`.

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
