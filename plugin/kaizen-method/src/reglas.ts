// LA TABLA: unica fuente de verdad del plugin.
//
// Cada entrada de REGLAS es una fila del contrato. De estos datos se DERIVAN:
//   - el guardia (`guard.ts` no tiene ninguna regla escrita a mano: despacha segun `patron`),
//   - el motivo de cada deniego (`motivo`, que lleva el `id` de la fila),
//   - las pruebas (`worker.test.ts` genera una prueba por fila con sus ejemplos),
//   - los textos que prometen (la tabla y "Que NO bloqueamos" del README se generan con
//     `bloqueTabla()` y `bloqueFuera()`, y una prueba exige que el README los contenga tal cual;
//     el valor por defecto del ajuste y la `description` del manifiesto se comprueban contra `patrones`).
// Ampliar el contrato es anadir una fila aqui (con sus ejemplos) y regenerar el README.
// Este fichero no importa nada: asi puede ejecutarse solo para generar el README (ver "Desarrollo").

/** Una condicion se cumple si se da CUALQUIERA de las cosas que lista. */
export type Condicion = {
  /** Alguna de estas letras como bandera corta (en un grupo `-rf` cuentan sus letras; el valor de una opcion no es bandera, ni lo que sigue a un `=`). */
  letras?: string
  /** Alguna de estas opciones largas, sin `=valor` salvo que la fila declare que la opcion admite valor (`largaConIgual`, `largaConValor`). */
  largas?: readonly string[]
  /** Hubo un `--` que cierra las opciones. */
  dobleGuion?: true
  /** Algun argumento empieza por este texto (por ejemplo `if=`). */
  argumentoCon?: string
  /** Algun argumento es este parametro de PowerShell o una abreviatura suya de al menos `minimo` letras (sin distinguir mayusculas). */
  parametro?: { nombre: string; minimo: number }
}

/** Cuando se aplica una fila: la orden, su subcomando opcional, como se leen sus opciones y que condiciones exige. */
export type Patron = {
  /** Nombre de la orden (sin ruta, en minusculas). */
  orden: string
  /** Si es verdadero, tambien vale `<orden>.<tipo>` (`mkfs.ext4`). */
  sufijoConPunto?: true
  /** Subcomando exigido (`reset` en `git reset`). */
  subcomando?: string
  /** Opciones globales de la orden que toman valor y van antes del subcomando (`git -C dir`). */
  globalesConValor?: readonly string[]
  /** Letras de opciones cortas que toman valor (`-o foo`, `-ofoo`). */
  cortaConValor?: string
  /** Opciones largas que toman el argumento siguiente como valor (`--push-option foo`); tambien admiten `--push-option=foo`. */
  largaConValor?: readonly string[]
  /**
   * Opciones largas que admiten un valor SOLO con `=` (`--force-with-lease=ref:sha`) y no consumen el argumento siguiente.
   * Una opcion larga que la fila no declara en esta lista ni en `largaConValor` no admite `=valor`: `--force=false` es
   * otra opcion distinta de `--force` y no cuenta.
   */
  largaConIgual?: readonly string[]
  /** TODAS estas condiciones deben cumplirse. */
  requiere: readonly Condicion[]
  /** Si se cumple CUALQUIERA de estas, la fila no se aplica. */
  salvo?: readonly Condicion[]
}

export type Regla = {
  /** Identificador estable de la fila; lo lleva cada deniego (en el motivo y en el registro). */
  id: string
  /** Como se nombra la fila en el motivo. */
  nombre: string
  /** Los patrones del metodo que cubre esta fila (cada uno se deniega tal cual). */
  patrones: readonly string[]
  patron: Patron
  /** Ejemplos que la tabla del README muestra como denegados. */
  ejemplosDenegar: readonly string[]
  /** Ejemplos que la tabla del README muestra como NO denegados. */
  ejemplosPermitir: readonly string[]
  /** Formas cercanas que esta fila declara FUERA de contrato (pasan; salen en "Que NO bloqueamos"). */
  ejemplosFuera: readonly string[]
  /** Variantes de borde que solo se prueban (no salen en el README). */
  variantes: { denegar: readonly string[]; permitir: readonly string[] }
  /** Alcance y limite de la fila, en una frase para el README. */
  nota: string
  /** Texto exacto que recibe el agente al denegar: por que, que hacer en su lugar y que no espere. */
  motivo: string
}

/** Orca rechaza un motivo de mas de 500 caracteres y entonces el agente solo ve un fallo opaco: se mantiene muy por debajo. */
export const MAX_MOTIVO = 480

const PORQUE_GENERAL =
  'esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4)'

function motivoDe(id: string, nombre: string, porque: string, alternativa: string): string {
  return (
    `Kaizen [${id}]: se denego \`${nombre}\` porque ${porque}. En su lugar, ${alternativa}. ` +
    'No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.'
  )
}

const GIT_GLOBALES = ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env'] as const
// La letra de unidad de Windows se arma por fragmentos para que el fichero no contenga una ruta absoluta literal.
const UNIDAD = 'C' + ':\\x'

export const REGLAS: readonly Regla[] = [
  {
    id: 'rm-rf',
    nombre: 'rm -rf',
    patrones: ['rm -rf', 'rm -fr'],
    patron: {
      orden: 'rm',
      requiere: [{ letras: 'rR', largas: ['--recursive'] }, { letras: 'f', largas: ['--force'] }]
    },
    ejemplosDenegar: ['rm -rf /', 'rm -fr build', 'rm -r -f x', 'rm -R -f x', 'rm --recursive --force x', 'sudo rm -rf x', 'bash -c "rm -rf x"'],
    ejemplosPermitir: ['rm x', 'rm -r x', 'rm -f x', 'rm -r=foo x', 'echo "(rm -rf x)"', 'bash script.sh -c "rm -rf x"'],
    ejemplosFuera: ['rm -r build'],
    variantes: {
      denegar: [
        'rm -rf /tmp/x',
        'rm -r -f /tmp/x',
        'rm --recursive --force /tmp/x',
        'rm -fr build',
        'rm -R -f build',
        '/bin/rm -Rf build',
        'cd x && rm -rf dist',
        'sudo -u deploy rm -rf /srv/datos',
        'FOO=1 rm -rf build',
        'echo listo\nrm -rf dist',
        'echo "$(rm -rf x)"',
        'sh -c \'bash -c "rm -rf x"\'',
        'bash -lc "rm -rf x"',
        'rm -rf x 2>/dev/null'
      ],
      permitir: [
        'rm build/output.log',
        'rm -f build/output.log',
        'rm -- -rf',
        'echo "error: rm -rf"',
        'git commit -m "docs: prohibe rm -rf y git reset --hard"',
        'sh script.sh -lc "rm -rf x"',
        'bash -x script.sh -c "rm -rf x"'
      ]
    },
    nota:
      'Recursivo (`-r`, `-R`, `--recursive`) y forzado (`-f`, `--force`) a la vez, en cualquier orden y repartidos en varias opciones. `rm -r` solo o `rm -f` solo no se deniegan. El `-c` que sigue al nombre de un script (`bash script.sh -c ...`) es un argumento del script, no del intérprete, y no se analiza.',
    motivo: motivoDe(
      'rm-rf',
      'rm -rf',
      PORQUE_GENERAL,
      'borra solo archivos concretos con `rm <ruta>` o mueve la carpeta fuera del repo, y si hace falta una eliminacion recursiva pidesela al Owner'
    )
  },
  {
    id: 'git-reset-hard',
    nombre: 'git reset --hard',
    patrones: ['git reset --hard'],
    patron: { orden: 'git', subcomando: 'reset', globalesConValor: GIT_GLOBALES, requiere: [{ largas: ['--hard'] }] },
    ejemplosDenegar: ['git reset --hard; echo ok', 'git -C repo reset --hard', 'bash -c "git reset --hard"'],
    ejemplosPermitir: ['git reset --soft HEAD~1', 'git reset HEAD f', 'git reset HEAD -- --hard', 'git reset --hard=false'],
    ejemplosFuera: [],
    variantes: {
      denegar: [
        'git reset --hard',
        'git -C repo reset --hard origin/main',
        'echo $(git reset --hard)',
        'git reset --hard>/dev/null',
        'git reset --hard &>/dev/null',
        'echo "$(printf \')\'; git reset --hard)"'
      ],
      permitir: ['git reset HEAD src/app.ts', 'sh script.sh -c "git reset --hard"', 'git reset --hard=true', 'git reset --hardx']
    },
    nota: '`git reset` con `--hard`, con o sin opciones globales de `git` delante (`-C dir`). `--hard` no admite valor: `--hard=false` es otra opción y no se deniega. Tras un `--` que cierra las opciones todo son rutas.',
    motivo: motivoDe(
      'git-reset-hard',
      'git reset --hard',
      PORQUE_GENERAL,
      'descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`'
    )
  },
  {
    id: 'git-checkout-doble-guion',
    nombre: 'git checkout --',
    patrones: ['git checkout --'],
    patron: {
      orden: 'git',
      subcomando: 'checkout',
      globalesConValor: GIT_GLOBALES,
      cortaConValor: 'bB',
      largaConValor: ['--orphan', '--conflict', '--pathspec-from-file'],
      requiere: [{ dobleGuion: true }]
    },
    ejemplosDenegar: ['git checkout -- src/app.ts'],
    ejemplosPermitir: ['git checkout -b rama', 'git restore f'],
    ejemplosFuera: ['git checkout .'],
    variantes: {
      denegar: ['git checkout -- f'],
      permitir: ['git checkout -b feature/nueva', 'git checkout -b nueva', 'git restore src/app.ts']
    },
    nota: 'Solo la forma con `--` (descartar archivos). `git checkout .` y las demás formas no se deniegan.',
    motivo: motivoDe(
      'git-checkout-doble-guion',
      'git checkout --',
      PORQUE_GENERAL,
      'descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`'
    )
  },
  {
    id: 'git-clean-fdx',
    nombre: 'git clean -fdx',
    patrones: ['git clean -fdx'],
    patron: {
      orden: 'git',
      subcomando: 'clean',
      globalesConValor: GIT_GLOBALES,
      cortaConValor: 'e',
      largaConValor: ['--exclude'],
      requiere: [{ letras: 'f', largas: ['--force'] }, { letras: 'd' }, { letras: 'x' }],
      salvo: [{ letras: 'n', largas: ['--dry-run'] }]
    },
    ejemplosDenegar: ['git clean -fdx', 'git clean -xdf', 'git clean -f -d -x'],
    ejemplosPermitir: ['git clean -n', 'git clean -fd', 'git clean -fdX', 'git clean -fdxn'],
    ejemplosFuera: ['git clean -fdX'],
    variantes: {
      denegar: ['git clean -fdx && echo ok', 'git clean -fdx -e foo'],
      permitir: ['git clean -fd -e xfoo']
    },
    nota: '`f` (o `--force`), `d` y `x` minúscula, sin `-n`/`--dry-run`. `-X` (solo los ignorados) no se deniega.',
    motivo: motivoDe(
      'git-clean-fdx',
      'git clean -fdx',
      PORQUE_GENERAL,
      'mira primero con `git clean -n` y borra solo los archivos concretos que sobran'
    )
  },
  {
    id: 'git-push-forzado',
    nombre: 'git push --force / -f',
    patrones: ['git push --force', 'git push -f'],
    patron: {
      orden: 'git',
      subcomando: 'push',
      globalesConValor: GIT_GLOBALES,
      cortaConValor: 'o',
      largaConValor: ['--push-option', '--repo', '--receive-pack', '--exec'],
      largaConIgual: ['--force-with-lease'],
      requiere: [{ letras: 'f', largas: ['--force', '--force-with-lease'] }]
    },
    ejemplosDenegar: [
      'git push --force origin main',
      'git push --force-with-lease origin main',
      'git push --force-with-lease=main:abc123 origin main:main',
      'git push --force-with-lease=refs/heads/main:abc origin main:main',
      'git push -f origin rama',
      'git push origin rama -f',
      'git push -uf origin rama',
      'git push -4f origin rama',
      'git push -6f origin rama',
      'git push -o -- origin main -f'
    ],
    ejemplosPermitir: [
      'git push origin rama',
      'git push --follow-tags',
      'git push -o -- origin main',
      'git push -ofoo origin rama',
      'git push --force=false origin main',
      'git push -u=false origin main',
      'git push -4=false origin main',
      'git push -v=false origin main',
      'git log -4',
      'git log -4 --oneline'
    ],
    ejemplosFuera: ['git push --force-if-includes origin main', 'git push origin +main'],
    variantes: {
      denegar: [
        'git push -f origin feature',
        'git push -uf origin feature',
        'git push -uf origin main',
        'git push -4f origin main',
        'git push -6f origin main',
        'git push --force-with-lease=<ref>:<sha> origin main:main',
        'git push --force-with-lease=refs/heads/main:0123456789abcdef0123456789abcdef01234567 origin main:main',
        'eval "git push -f"',
        'git push origin feature -f',
        'git push origin main --force>/dev/null',
        'git push origin main --force > /dev/null',
        'git push origin main --force-with-lease>log',
        'git push origin main -f 2>&1',
        'git push -f>>log origin main',
        'git push -o foo -f origin main',
        'git push --push-option -- origin main -f',
        'git push -o --help origin main -f',
        'git push -o --version origin main -f',
        'git push --push-option --help --force'
      ],
      permitir: [
        'git push origin feature',
        'git push --follow-tags origin main',
        'git push -ofoo origin main',
        'git push -o foo origin main',
        'git push --push-option=foo origin main',
        'git push --push-option foo origin main',
        'git push -4 origin main',
        'git push -o valor origin main',
        'git push --exec=-f origin main',
        'git push --receive-pack=-f origin main',
        'git push --upload-pack=-f origin main',
        'git push --push-option=-f origin main',
        'git push --repo=-f origin main',
        'git push -o --help origin main',
        'git push -h',
        'git push --force=false origin main',
        'git push --force=true origin main',
        'git push --forced origin main',
        'git push --force-if-includes=x origin main',
        'git push --no-force origin main'
      ]
    },
    nota:
      'Las opciones `--force`, `--force-with-lease` (con o sin `=valor`) y `-f` (suelta o dentro de un grupo, también `-4f` y `-6f`), **en cualquier rama**: el plugin no sabe cuál es la base de cada repositorio. Solo `--force-with-lease` admite `=valor` (la fila lo declara): `--force=false` no es `--force` y no se deniega. La forma de refspec con `+` (`git push origin +rama`) y `--force-if-includes` **no** están en la fila: quedan fuera de contrato y pasan.',
    motivo: motivoDe(
      'git-push-forzado',
      'git push --force / -f',
      'el metodo Kaizen prohibe forzar la rama base (FLUJO-Y-COMPUERTAS.md, seccion 4) y el plugin no sabe cual es la base: por eso niega esas opciones en cualquier rama',
      'usa un `git push` normal (tras `git fetch` e integrar los cambios remotos) o integra en local con `git merge --ff-only`'
    )
  },
  {
    id: 'mkfs',
    nombre: 'mkfs',
    patrones: ['mkfs'],
    patron: { orden: 'mkfs', sufijoConPunto: true, requiere: [] },
    ejemplosDenegar: ['mkfs.ext4 /dev/sda', 'mkfs /dev/sdb1'],
    ejemplosPermitir: ['grep -rn mkfs docs/', 'command -v mkfs', 'mkfs --help'],
    ejemplosFuera: [],
    variantes: {
      denegar: ['command mkfs /dev/sdb', 'sudo mkfs /dev/sdb'],
      permitir: ['command -V mkfs', 'command -v mkfs.ext4', 'which mkfs', 'type mkfs', 'mkfs --version', 'mkfs -h', 'sudo -l mkfs', 'sudo --list mkfs']
    },
    nota: '`mkfs` y `mkfs.<tipo>` como orden; el nombre en un argumento no cuenta, y una consulta (`command -v mkfs`, `which mkfs`) o pedir ayuda (`mkfs --help`) no ejecuta nada y no se deniega.',
    motivo: motivoDe('mkfs', 'mkfs', PORQUE_GENERAL, 'no formatees dispositivos desde un agente: escala la tarea al Owner')
  },
  {
    id: 'dd-if',
    nombre: 'dd if=',
    patrones: ['dd if='],
    patron: { orden: 'dd', requiere: [{ argumentoCon: 'if=' }] },
    ejemplosDenegar: ['dd if=/dev/zero of=/dev/sda'],
    ejemplosPermitir: ['echo "dd if=/dev/zero"', 'git diff HEAD --stat'],
    ejemplosFuera: [],
    variantes: { denegar: [], permitir: [] },
    nota: '`dd` con un argumento `if=`.',
    motivo: motivoDe(
      'dd-if',
      'dd if=',
      PORQUE_GENERAL,
      'no leas ni escribas dispositivos con `dd` desde un agente; para copiar archivos usa `cp`'
    )
  },
  {
    id: 'remove-item-recurse',
    nombre: 'Remove-Item -Recurse',
    patrones: ['Remove-Item -Recurse'],
    patron: { orden: 'remove-item', requiere: [{ parametro: { nombre: 'recurse', minimo: 1 } }] },
    ejemplosDenegar: ['Remove-Item -Recurse .\\x', 'Get-ChildItem | Remove-Item -Path x -Recurse -Force'],
    ejemplosPermitir: ['Remove-Item x', 'Get-ChildItem -Recurse'],
    ejemplosFuera: [],
    variantes: {
      denegar: [
        `Remove-Item -Recurse ${UNIDAD}`,
        'pwsh -Command "Remove-Item x -Recurse"',
        'Get-ChildItem x | Remove-Item -Path y -Recurse -Force',
        'Remove-Item x -r',
        'Remove-Item x -Rec',
        'Remove-Item x -Recurse:$true'
      ],
      permitir: ['Remove-Item .\\build\\output.log', 'Remove-Item x -Recurse:$false', 'Get-ChildItem -Recurse src', 'pwsh -File script.ps1 -Command "Remove-Item x -Recurse"']
    },
    nota: '`Remove-Item` con `-Recurse` o su abreviatura (`-r`, `-rec`…); `-Recurse:$false` lo apaga y no se deniega. Los alias (`ri`, `del`) y las demás órdenes de PowerShell no se cubren.',
    motivo: motivoDe(
      'remove-item-recurse',
      'Remove-Item -Recurse',
      PORQUE_GENERAL,
      'elimina elementos concretos con `Remove-Item <ruta>` sin `-Recurse` y pide al Owner cualquier borrado recursivo'
    )
  }
]

/**
 * CONSULTAS: preguntar por una orden no es ejecutarla. El guardia las lee de aqui:
 *  - `envoltorios`: un envoltorio con alguna de esas letras como opcion es una consulta (`command -v mkfs`, `command -V mkfs.ext4`);
 *    el nombre que le sigue es un NOMBRE que se busca, no una orden, y el pelado no lo promueve a ejecutable;
 *    `sudo -l mkfs` y `sudo --list mkfs` preguntan que puede ejecutar el usuario: tampoco elevan ni ejecutan nada;
 *  - `opciones`: un binario con una de ellas como OPCION PROPIA (antes de un `--`, y nunca el valor de otra opcion) solo imprime ayuda
 *    o version y no ejecuta nada (`mkfs --help`, `mkfs -h`, `rm --version`). No esta `-V`: en `mkfs` es `--verbose`.
 * `which`, `type` y `whereis` no son envoltorios: sus argumentos nunca estan en posicion de orden.
 */
export const CONSULTAS: {
  envoltorios: readonly { orden: string; letras: string; largas?: readonly string[] }[]
  opciones: readonly string[]
} = {
  envoltorios: [
    { orden: 'command', letras: 'vV' },
    { orden: 'sudo', letras: 'l', largas: ['--list'] }
  ],
  opciones: ['--help', '--version', '-h']
}

/**
 * LISTA BLANCA de los literales que el codigo (fuera de este modulo y de las pruebas) puede contener y que NO son nombres de ordenes de
 * una regla: interpretes, nombres de opcion, sintaxis del shell, nombres de hook y de llamada, identificadores internos, mensajes cortos
 * y expresiones regulares. La prueba exige que CADA literal del codigo, en cualquier posicion (comparacion, parentesis, argumento de
 * `includes`, fragmento de una concatenacion...), este aqui; la unica excepcion es la prosa de cuatro o mas palabras que no es una orden
 * y no se compara (mensajes y el prompt del ciclo). Una orden nueva escrita a mano no esta y hace fallar la prueba. Ampliar la lista
 * es una decision visible en un diff de datos.
 */
export const LITERALES_NO_ORDEN: readonly { categoria: string; valores: readonly string[] }[] = [
  {
    categoria: "envoltorio o palabra de control del shell que el guardia pela o interpreta",
    valores: ["sudo", "doas", "nohup", "time", "exec", "command", "builtin", "xargs", "env", "nice", "ionice", "stdbuf", "timeout", "setsid", "then", "do", "else", "elif", "if", "while", "until", "!", "{", "}", "eval"]
  },
  {
    categoria: "interprete de ordenes",
    valores: ["sh", "bash", "zsh", "dash", "ksh", "ash", "fish", "pwsh", "powershell", "pwsh.exe", "powershell.exe"]
  },
  {
    categoria: "opcion de un interprete o de un envoltorio",
    valores: ["--rcfile", "--init-file", "-u", "-g", "-h", "-p", "-C", "-T", "-r", "-t", "-U", "-S", "-n", "-c", "-s", "-k", "-I", "-P", "-L", "-d", "-E", "-a", "-", "--", "-f", "-file", "-executionpolicy", "-ep", "-windowstyle", "-w", "-workingdirectory", "-wd", "-inputformat", "-outputformat", "-configurationname", "-version", "-psconsolefile", "c"]
  },
  {
    categoria: "sintaxis del shell (separadores, comillas, redireccion, sustitucion)",
    valores: ["", "#", "\\", "'", "\"", "(", ")", "$", "`", "<", ">", "&", "|", " ", "=", "n", "t", ";", ";&|()nr`", ":", "$1", "${}...", "local:${}", " / "]
  },
  {
    categoria: "segmentos de la ruta del descriptor abierto en Linux (el confinamiento del historial confirma que queda dentro de la raiz)",
    valores: ["proc", "self", "fd"]
  },
  {
    categoria: "valor de PowerShell",
    valores: ["$false"]
  },
  {
    categoria: "plantilla del sufijo con punto (`mkfs.<tipo>`)",
    valores: ["${}."]
  },
  {
    categoria: "tipo (`typeof`)",
    valores: ["string", "object", "number"]
  },
  {
    categoria: "campo de la entrada de una herramienta del agente",
    valores: ["cmd", "script", "commands"]
  },
  {
    categoria: "modulo importado",
    valores: ["./reglas", "./guard", "./ciclo", "./protocol", "./cli", "./remoto", "orca", "orca/worker"]
  },
  {
    categoria: "hook, comando, ajuste y llamada del anfitrion",
    valores: ["terminal.send", "agent.tool.before", "kaizen.activarCiclo", "kaizen.estadoCiclo", "patronesProhibidos", "proyecto", "automation.list", "automation.update", "automation.create", "project.list", "notifications.show", "kaizen.estado", "kaizen.activar", "kaizen.flota", "kaizen.abrir", "kaizen.nodos", "kaizen.remoto", "vetos", "workspace.list", "workspace.open", "contadores"]
  },
  {
    categoria: "identificador del ciclo semanal",
    valores: ["kaizen-org", "antigravity", "America/Bogota", "es-CO", "kaizen-method:ciclo-semanal:v1", "Kaizen ·"]
  },
  {
    categoria: "estado de un workspace (workspace.list), host y valores de formato de fecha",
    valores: ["working", "permission", "active", "inactive", "local", "2-digit", "Workspace abierto."]
  },
  {
    categoria: "separadores de los textos del panel y de los comandos",
    valores: ["@", ", ", "${} · ${}", "${} (${})"]
  },
  {
    categoria: "resultado de Promise.allSettled y clave de una fila sin id",
    valores: ["fulfilled", "rejected", "sin-id-${}"]
  },
  {
    categoria: "mensaje corto",
    valores: ["nunca", "activa", "desactivada", "sin motivo", "No hay automatizaciones.", "Kaizen: ciclo semanal", " (${})"]
  },
  {
    categoria: "rutas, argumentos y plataformas del CLI de Orca (cli.ts: observar otras maquinas, solo lectura)",
    valores: ["\"\"${}\" ${}\"", "${}${}app.asar.unpacked${}out${}cli${}index.js", "${}${}bin${}${}", "${}${}resources", "${}${}runtime${}bun-aot${}orca-runtime${}", "${}/Resources", "${}/bin/orca-ide", "--environment", "--json", "--orca-internal-child", ".exe", "/", "/c", "/d", "/opt/Orca/resources/bin/orca-ide", "/s", "/usr/bin/orca", "/usr/bin/orca-ide", "1", "C:", "ORCA_ENVIRONMENT", "ORCA_PAIRING_CODE", "System32", "Windows", "\\\\", "cli", "cmd.exe", "darwin", "linux", "node:child_process", "node:fs", "orca.cmd", "utf8", "win32"]
  },
  {
    categoria: "consultas del CLI de Orca a un servidor emparejado, estados de agente y plugin Kaizen (remoto.ts)",
    valores: ["--limit", "Este Orca", "automations", "automations list", "blocked", "done", "environment", "host", "javalenciacai.kaizen-method", "list", "plugin", "plugin list", "ps", "waiting", "worktree", "worktree ps"]
  },
  {
    categoria: "candidatos del CLI de Orca (cli.ts): metodos, codigos de fin del diagnostico, variables que se limpian y nombres de ejecutables",
    valores: ["${}${}${}", "${}${}app.asar.unpacked", "${}${}out${}cli${}index.js", "${}/MacOS/Orca", "?", "BUN_BE_BUN", "BUN_OPTIONS", "COMSPEC", "EACCES", "EINVAL", "ELECTRON_RUN_AS_NODE", "ENOENT", "EPERM", "NODE_OPTIONS", "ORCA_CLI_HANDOFF", "Orca", "Orca.exe", "bin", "bun-aot", "electron-node", "no-json", "node:os", "ok", "ok-false", "orca-ide", "runtime", "salida", "spawn-error"]
  },
  {
    categoria: "contrato de errores (errores.ts y sus sitios de captura): categorias cerradas, rutas de importacion y contextos fijos del registro",
    valores: ["${}: ${}", "./errores", "accion_fallida", "acceso no autorizado", "almacenamiento_fallido", "cli_argumento", "cli_identificador", "cli_inalcanzable", "cli_lanzamiento", "cli_no_disponible", "cli_rechazado", "cli_respuesta", "cli_salida", "cli_sin_acceso", "cli_sin_respuesta", "cli_sin_runtime", "consulta_fallida", "el almacenamiento fallo", "la accion fallo", "la consulta fallo", "la lectura fallo", "lectura_fallida", "nodo no alcanzable", "project.list no respondio", "tiempo_agotado", "workspace.list no respondio"]
  },
  {
    categoria: "codigos del CLI de Orca que se traducen a categorias cerradas (cli.ts) y rutas prohibidas",
    valores: [".", "..", "/${}", "/bin/orca", "connection_failed", "invalid_argument", "runtime_unavailable", "unauthorized", "unreachable"]
  },
  {
    categoria: "variables heredadas que se quitan del entorno del lanzador del CLI de Orca (cli.ts)",
    valores: ["NODE_REPL_EXTERNAL_MODULE", "ORCA_NODE_OPTIONS", "ORCA_NODE_REPL_EXTERNAL_MODULE", "ORCA_APP_EXECUTABLE", "ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT", "ORCA_CLI_ELECTRON_EXECUTABLE", "ORCA_CLI_APP_ROOT", "ORCA_APP_RESOURCES_PATH", "ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER"]
  },
  {
    categoria: "carpeta de la app de Orca en Windows y respaldo del runtime propio (cli.ts)",
    valores: ["${}${}bin${}orca.exe", "app.asar", "app.asar.unpacked", "function"]
  },
  {
    categoria: "medida de engram cloud (engramsync.ts, Bloque C): unico ejecutable y argv fijo de solo lectura (`cloud status [--project <nombre>]`), mensajes genericos y modulo",
    valores: ["engram", "cloud", "status", "--project", "salida no reconocida", "salida", "./engramsync", "/usr/local/bin:/usr/bin:/bin", "HOME", "LANG", "LC_ALL", "ENGRAM_CLOUD_SERVER", "ENGRAM_CLOUD_TOKEN", "ENGRAM_DATA_DIR", "ENGRAM_PORT", "/usr/local/bin/engram", "/usr/bin/engram", "/opt/homebrew/bin/engram", "${}/.local/bin/engram"]
  },
  {
    categoria: "medida de engram cloud en Windows (engramsync.ts): plataformas, variables del perfil, rutas fijas de `engram.exe` y causas de fallo como codigos cerrados",
    valores: ["posix", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SystemRoot", "TEMP", "TMP", "${};${}", "${}${}System32;${}", "C:", "\\", "Windows", "System32", "Program Files", "${}\\go\\bin\\engram.exe", "${}\\.local\\bin\\engram.exe", "${}\\scoop\\shims\\engram.exe", "${}\\Programs\\engram\\engram.exe", "${}\\engram\\engram.exe", "ErrorEngram", "engram tardo demasiado", "no-instalado", "plazo", "fallo", "no-medida"]
  },
  {
    categoria: "expresion",
    valores: ["[\\\\/]+$", "^\\/(?!\\/)", "[\\\\/\\u0000-\\u001f]"]
  },
  {
    categoria: "variables de entorno que fijan la raiz de una fuente de historial, solo si son una ruta absoluta de la plataforma (mcpsio.ts)",
    valores: ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "XDG_CONFIG_HOME"]
  },
  {
    categoria: "uso de los MCP leido del historial local de Claude Code (historial.ts, mcpsio.ts, worker.ts): tipo de mensaje, tipo de bloque, extension, carpetas y modulos",
    valores: ["assistant", "tool_use", "${}:${}", "./historial", "node:fs/promises", ".claude", "projects", ".jsonl", "ahora", "${}${}", "r", ".", "tope_bytes_archivo", "tope_bytes_total", "tope_lineas", "linea_larga", "tiempo", "listado", "identidad", "ilegible", "historialParcial", "historialOmisiones"]
  },
  {
    categoria: "uso de los MCP leido del historial local de Codex (historialcodex.ts, mcps.ts, mcpsio.ts, protocol.ts, worker.ts): tipos de linea de la sesion, tipo y estado de la llamada, carpetas de sesiones, fuentes y modulo",
    valores: ["session_meta", "turn_context", "event_msg", "item_completed", "McpToolCall", "completed", "\"McpToolCall\"", "\"turn_context\"", "\"session_meta\"", "-", "_", ".codex", ".config", "codex-accounts", "home", "sessions", "claude-code", "codex", "fuentesHistorial", "./historialcodex"]
  },
  {
    categoria: "uso de los MCP leido del historial local de Antigravity lanzado por Orca (historialantigravity.ts, mcpsio.ts, protocol.ts, worker.ts): estado del paso, herramienta de llamadas MCP, carpetas y archivo del transcript, fuente y modulo",
    valores: ["DONE", "call_mcp_tool", "brain", ".system_generated", "logs", "transcript.jsonl", "agy-sessions", "antigravity", "./historialantigravity"]
  },
  {
    categoria: "expresion",
    valores: ["^[\\p{L}\\p{M}\\p{N} ._+()-]+$", "^(?:\\/[A-Za-z0-9._-]+)+\\/?$", "^[A-Za-z]:(?:[\\\\/][A-Za-z0-9._-]+)+[\\\\/]?$", "^[A-Za-z]:"]
  },
  {
    categoria: "nombres que nunca son un proyecto: cuentas y carpetas del sistema (mcps.ts, proyectoDeCwd)",
    valores: ["root", "admin", "administrator", "user", "users", "guest", "default", "public", "system", "nobody", "daemon", "ubuntu"]
  },
  {
    categoria: "expresion",
    valores: ["^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", "^\\s*Cloud status:"]
  },
  {
    categoria: "salud de la sincronizacion de engram cloud (mcps.ts, protocol.ts): estados y tipo `boolean`",
    valores: ["alerta", "sin-medir", "boolean"]
  },
  {
    categoria: "expresion",
    valores: ["^\\s*Cloud status:\\s*configured\\b", "^\\s*Auth status:\\s*ready\\b", "^\\s*Project enrollment:\\s*(.*)$", "^not enrolled\\b", "^enrolled\\b"]
  },
  {
    categoria: "MCP obligatorios (mcps.ts, mcpsio.ts, worker.ts, protocol.ts): hook de uso, clave de almacenamiento, estados, esquema y lectura de la lista curada",
    valores: ["agent.tool.after", "kaizen.mcps", "usoMcp", "maquina", "herramientas", "servidores", "sin proyecto", "mcp__", "__", "::", "kaizen.uso-mcp/1", "sin-uso", "antiguo", "reciente", "./mcps", "./mcpsio", "node:path", "../mcps-obligatorios.json", "${}${}.claude.json"]
  },
  {
    categoria: "expresion",
    valores: ["^[a-z0-9][a-z0-9-]*$", "^[A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?$", "[\\\\/]+", "^[A-Za-z]:$", "\\s+", "\\r?\\n", "\\\\([\"\\\\$`])", "^\\d+$", "^.*[\\\\/]", "^[A-Za-z_]\\w*=", "^-[A-Za-z]+$", "^-[0-9A-Za-z]", "^[-+]", "[oO]$", "^\\+[oO]$", "^-(c|co|com|comm|comma|comman|command)$", "[\"%!&|<>^]", "\\.(cmd|bat)$", "^[A-Za-z0-9._-]+$", "^[A-Za-z0-9._=:-]+$", "^[A-Za-z]:[\\\\/]", "[\\u0000-\\u001f\\u007f]", "^[a-z][a-z-]*$", "^orca-runtime(\\.exe)?$", "(?:\\b[A-Za-z]:[\\\\/]|\\\\\\\\)\\S*", "[a-z][a-z0-9+.-]*:\\/\\/\\S+", "\\/", "\\b[A-Za-z_][A-Za-z0-9_]*=\\S+", "^[a-z0-9_.-]{1,48}$", "(^|[\\s\"'(=:,;])\\/[^\\s\"')]*", "\\b[A-Za-z_][A-Za-z0-9_]*\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|\\S+)", "\"(?:[a-z][a-z0-9+.-]*:\\/\\/)[^\"]*\"|'(?:[a-z][a-z0-9+.-]*:\\/\\/)[^']*'|[a-z][a-z0-9+.-]*:\\/\\/\\S+", "\"(?:[A-Za-z]:[\\\\/]|\\\\\\\\|\\/)[^\"]*\"", "'(?:[A-Za-z]:[\\\\/]|\\\\\\\\|\\/)[^']*'", "(?:[A-Za-z]:[\\\\/]|\\\\\\\\[^\\s\\\\/]+[\\\\/])[^\\r\\n\"';,)]*", "(?:^|(?<=[\\s(:,]))\\/[A-Za-z0-9._-]+(?:\\/[A-Za-z0-9._ -]*[A-Za-z0-9._-]+)*", "\\S*\\\\\\S*", "\\b[\\p{L}_][\\p{L}\\p{N}_]*\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s;,)]+)", "\"[a-z][a-z0-9+.-]*:\\/\\/[^\"]*\"|'[a-z][a-z0-9+.-]*:\\/\\/[^']*'|[a-z][a-z0-9+.-]*:\\/\\/[^\\s\"';,)]+", "\"(?:[A-Za-z]:[\\\\/]|\\\\\\\\|~?\\/)[^\"]*\"|'(?:[A-Za-z]:[\\\\/]|\\\\\\\\|~?\\/)[^']*'", "(?:^|(?<=[\\s(:,[~]))~?\\/(?![/\\s])[^\\r\\n\"';,)]*", "[^\\s\"';,)]*\\\\[^\\r\\n\"';,)]*"]
  }
]

/** Formas que no son de ninguna fila y se declaran fuera de contrato (salen en "Que NO bloqueamos"). */
export const FUERA_GENERAL: readonly { ejemplo: string; nota: string }[] = [
  { ejemplo: 'ri -r build', nota: 'un alias de PowerShell no es `Remove-Item`' },
  { ejemplo: 'find . -delete', nota: 'borra sin `rm`' },
  { ejemplo: 'git branch -D rama', nota: 'otras órdenes destructivas de `git` no están en la tabla' },
  { ejemplo: 'git stash drop', nota: 'descarta un stash; no está en la tabla' },
  { ejemplo: 'eval "$(echo cm0gLXJm | base64 -d)"', nota: 'una orden construida en tiempo de ejecución no se puede leer' },
  { ejemplo: 'cmd=rm; $cmd -rf x', nota: 'una orden que sale de una variable no se resuelve' },
  { ejemplo: 'sh -c "$(printf \'rm -%s x\' rf)"', nota: 'una cadena armada por otra orden no se evalúa' }
]

/** Comandos corrientes que tienen que pasar (borde del analisis, sin fila propia). Solo se prueban. */
export const PERMITIDOS_GENERALES: readonly string[] = [
  'git status',
  'git status > /tmp/salida.txt',
  'git status 2>&1',
  'git log --oneline >log.txt',
  'git --git-dir=fo.git status',
  'git diff HEAD --stat',
  'git commit -m "a; git push -f"',
  'echo "error: rm -rf"',
  'echo "$(echo hola)"',
  'echo "$(echo "a)b")"',
  'bash -c "ls -la"',
  'sh -c "echo hola"',
  'echo hola'
]

/** Los patrones del metodo, derivados de las filas (para el ajuste `patronesProhibidos` y la `description`). */
export const PATRONES_DEL_METODO: readonly string[] = REGLAS.flatMap((r) => r.patrones)

// ------------------------------------------------------------ textos derivados del README

export const MARCA_TABLA = ['<!-- reglas:tabla:inicio -->', '<!-- reglas:tabla:fin -->'] as const
export const MARCA_FUERA = ['<!-- reglas:fuera:inicio -->', '<!-- reglas:fuera:fin -->'] as const
export const MARCA_DETALLE = ['<!-- reglas:detalle:inicio -->', '<!-- reglas:detalle:fin -->'] as const
export const MARCA_MOTIVO = ['<!-- reglas:motivo:inicio -->', '<!-- reglas:motivo:fin -->'] as const

// En los textos la unidad de Windows se muestra como `<unidad>:` (el README no lleva una ruta absoluta literal).
const celda = (ejemplos: readonly string[]): string =>
  ejemplos.length === 0 ? '—' : ejemplos.map((e) => `\`${e.split(UNIDAD).join('<unidad>:\\x').replace(/\|/g, '\\|').replace(/\n/g, '\\n')}\``).join(', ')

/** Las lineas de la tabla del README: una por regla, en el orden de REGLAS. */
export function filasTabla(reglas: readonly Regla[] = REGLAS): string[] {
  return reglas.map(
    (r, i) =>
      `| ${i + 1} | ${celda(r.patrones)} | ${celda(r.ejemplosDenegar)} | ${celda(r.ejemplosPermitir)} | ${r.nota} |`
  )
}

/**
 * Las CINCO columnas de una fila tal como las muestran las superficies de texto (README, manifiesto y ajuste):
 * patron, ejemplos, variantes, nota y motivo. Es la unica proyeccion que se compara: nada de una fila queda fuera.
 */
export function columnasDeFila(r: Regla): {
  patron: string
  ejemplos: string
  variantes: { denegar: string; permitir: string }
  nota: string
  motivo: string
} {
  return {
    patron: celda(r.patrones),
    ejemplos: `${celda(r.ejemplosDenegar)} | ${celda(r.ejemplosPermitir)}`,
    variantes: { denegar: celda(r.variantes.denegar), permitir: celda(r.variantes.permitir) },
    nota: r.nota,
    motivo: r.motivo
  }
}

/** Lineas de detalle del README: por cada fila, sus variantes (las que se deniegan y las que no) y su motivo exacto. */
export function lineasDetalle(reglas: readonly Regla[] = REGLAS): string[] {
  return reglas.flatMap((r, i) => [
    `- **Fila ${i + 1} · \`${r.id}\`**`,
    `  - Variantes que se deniegan: ${celda(r.variantes.denegar)}`,
    `  - Variantes que no se deniegan: ${celda(r.variantes.permitir)}`,
    `  - Motivo que recibe el agente: ${r.motivo}`
  ])
}

/** Bloque del README con las variantes y el motivo de cada fila (marcas incluidas). */
export function bloqueDetalle(reglas: readonly Regla[] = REGLAS): string {
  return [MARCA_DETALLE[0], ...lineasDetalle(reglas), MARCA_DETALLE[1]].join('\n')
}

/** `description` del manifiesto: enumera los patrones de las filas (derivada de los datos, se compara tal cual). */
export function descripcionManifiesto(reglas: readonly Regla[] = REGLAS): string {
  return (
    `Deniega las formas enumeradas en la tabla de su README (${reglas.flatMap((r) => r.patrones).join(', ')}) y activa el Ciclo de Gobierno semanal. ` +
    'Lo que no esta en esa tabla no se bloquea: es un veto contra accidentes, no un limite de seguridad.'
  )
}

/** Valor por defecto del ajuste `patronesProhibidos`: los patrones de las filas, uno por linea. */
export function ajustePorDefecto(reglas: readonly Regla[] = REGLAS): string {
  return reglas.flatMap((r) => r.patrones).join('\n')
}

/** Bloque del README con la tabla de "Que bloqueamos" (marcas incluidas). */
export function bloqueTabla(reglas: readonly Regla[] = REGLAS): string {
  return [
    MARCA_TABLA[0],
    '| # | Patrones | Se deniega (ejemplos) | No se deniega (ejemplos) | Alcance y límite |',
    '| ---: | --- | --- | --- | --- |',
    ...filasTabla(reglas),
    MARCA_TABLA[1]
  ].join('\n')
}

/** Todas las formas declaradas fuera de contrato, en el orden en que salen en el README. */
export function formasFuera(reglas: readonly Regla[] = REGLAS): string[] {
  return [...reglas.flatMap((r) => r.ejemplosFuera), ...FUERA_GENERAL.map((f) => f.ejemplo)]
}

/** Bloque del README de "Que NO bloqueamos": las formas y la nota de cada una (marcas incluidas). */
export function bloqueFuera(reglas: readonly Regla[] = REGLAS): string {
  const porRegla = reglas.filter((r) => r.ejemplosFuera.length > 0).map(
    (r) => `- Fila \`${r.id}\`: ${celda(r.ejemplosFuera)}. ${r.nota}`
  )
  const generales = FUERA_GENERAL.map((f) => `- \`${f.ejemplo}\`: ${f.nota}.`)
  return [MARCA_FUERA[0], '```text', ...formasFuera(reglas), '```', '', ...porRegla, ...generales, MARCA_FUERA[1]].join('\n')
}

/** Bloque del README con el motivo exacto de una fila (marcas incluidas). */
export function bloqueMotivo(id: string, reglas: readonly Regla[] = REGLAS): string {
  const regla = reglas.find((r) => r.id === id)
  if (regla === undefined) throw new Error(`no hay una fila ${id}`)
  return [MARCA_MOTIVO[0], `> ${regla.motivo}`, MARCA_MOTIVO[1]].join('\n')
}

/** Fila cuyo motivo se muestra de ejemplo en el README. */
export const FILA_DEL_EJEMPLO = 'git-reset-hard'

/** Vista corta de las filas armadas para el panel: id, nombre y las formas que cada una deniega. */
export function resumenDeReglas(reglas: readonly Regla[] = REGLAS): { id: string; nombre: string; formas: string }[] {
  return reglas.map((r) => ({ id: r.id, nombre: r.nombre, formas: r.patrones.join(' / ') }))
}
