// Logica pura del guardia: sin importar `orca`, para probarla sola.

export type Regla = { id: string; patron: RegExp; alternativa: string }

// Una orden empieza al inicio del texto, tras un separador de ordenes o dentro de `sh -c "..."`.
// Asi `echo "error: rm -rf"` no deniega y `bash -c "rm -rf x"` si.
const SHELL_C =
  String.raw`(?:\S*/)?(?:(?:ba|z|da|k)?sh|pwsh|powershell)\s+(?:-\S+\s+)*-(?:\w*c|command)\s+["']?`
const INICIO = String.raw`(?:^|[;&|(){}\n\r` + '`' + String.raw`]|\$\(|` + SHELL_C + String.raw`)\s*`
const ENVOLTURA =
  String.raw`(?:(?:sudo|doas|nohup|time|exec|command|builtin|xargs|env|nice|then|do|else|eval)\s+(?:-\S+\s+(?:[^\s-]\S*\s+)?)*` +
  String.raw`|[A-Za-z_]\w*=\S*\s+)*(?:\S*/)?`
const RESTO = String.raw`[^;&|\n\r]*`
const GIT = String.raw`git(?:\s+(?:-[cC]\s+\S+|-\S+))*\s+`
const FIN = String.raw`(?=\s|$)`

const orden = (cuerpo: string): RegExp => new RegExp(INICIO + ENVOLTURA + cuerpo, 'i')

export const REGLAS: readonly Regla[] = [
  {
    id: 'rm -rf',
    // rm -rf, rm -fr, rm -Rf, rm -r -f, rm --recursive --force
    patron: orden(
      String.raw`rm(?=\s)(?=${RESTO}\s(?:-[a-z]*r[a-z]*|--recursive)${FIN})(?=${RESTO}\s(?:-[a-z]*f[a-z]*|--force)${FIN})`
    ),
    alternativa:
      'borra solo archivos concretos con `rm <ruta>` o mueve la carpeta fuera del repo, y si hace falta una eliminacion recursiva pidesela al Owner'
  },
  {
    id: 'git reset --hard',
    patron: orden(GIT + String.raw`reset(?=\s)${RESTO}\s--hard${FIN}`),
    alternativa:
      'descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`'
  },
  {
    id: 'git checkout --',
    patron: orden(GIT + String.raw`checkout(?=\s)${RESTO}\s--${FIN}`),
    alternativa:
      'descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`'
  },
  {
    id: 'git clean -fdx',
    patron: orden(GIT + String.raw`clean(?=\s)${RESTO}\s-(?=[a-z]*f)(?=[a-z]*d)(?=[a-z]*x)[a-z]+${FIN}`),
    alternativa: 'mira primero con `git clean -n` y borra solo los archivos concretos que sobran'
  },
  {
    id: 'git push --force',
    // --force y -f; --force-with-lease NO entra: depende de la rama y la regula el FLUJO.
    patron: orden(GIT + String.raw`push(?=\s)${RESTO}\s(?:--force(?![-\w])|-[a-z]*f[a-z]*${FIN})`),
    alternativa:
      'haz `git fetch`, integra los cambios remotos en tu rama y empuja sin forzar (en una rama propia, abre un PR nuevo)'
  },
  {
    id: 'mkfs',
    patron: orden(String.raw`mkfs(?:\.[a-z0-9]+)?${FIN}`),
    alternativa: 'no formatees dispositivos desde un agente: escala la tarea al Owner'
  },
  {
    id: 'dd if=',
    patron: orden(String.raw`dd\s+(?:[^\s;&|]+\s+)*?if=`),
    alternativa: 'no leas ni escribas dispositivos con `dd` desde un agente; para copiar archivos usa `cp`'
  },
  {
    id: 'Remove-Item -Recurse',
    patron: orden(String.raw`remove-item(?=\s)${RESTO}\s-recurse(?![\w-])`),
    alternativa: 'elimina elementos concretos con `Remove-Item <ruta>` sin `-Recurse` y pide al Owner cualquier borrado recursivo'
  }
]

// Lineas del ajuste que ya cubre la lista del metodo (la lista por defecto del ajuste).
const CANONICAS = new Set(
  ['rm -rf', 'rm -fr', 'git reset --hard', 'git checkout --', 'git clean -fdx', 'git push --force', 'git push -f', 'mkfs', 'dd if=', 'Remove-Item -Recurse'].map(
    normaliza
  )
)

function normaliza(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Patrones extra del usuario: una linea cada uno, texto literal; vacias, comentarios (#) y las del metodo se ignoran. */
export function extrasDelAjuste(valor: unknown): string[] {
  if (typeof valor !== 'string') return []
  return valor
    .split(/\r?\n/)
    .map(normaliza)
    .filter((l) => l !== '' && !l.startsWith('#') && !CANONICAS.has(l))
}

export function motivo(id: string, alternativa: string): string {
  return (
    `Kaizen: se denego \`${id}\` porque el metodo Kaizen prohibe los comandos destructivos (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4). ` +
    `En su lugar, ${alternativa}.`
  )
}

/** Devuelve el motivo de rechazo o `undefined` si el comando puede pasar. Sincrono: decide antes de cualquier espera. */
export function evaluar(comando: string, extras: readonly string[] = []): string | undefined {
  for (const regla of REGLAS) {
    if (regla.patron.test(comando)) return motivo(regla.id, regla.alternativa)
  }
  const bajo = comando.toLowerCase()
  for (const extra of extras) {
    if (bajo.includes(extra)) {
      return motivo(extra, 'reescribe el comando sin ese fragmento o pide al Owner que lo ejecute (lo prohibe un ajuste local de esta maquina)')
    }
  }
  return undefined
}

/** Textos ejecutables de la entrada de una herramienta del agente (Bash y equivalentes). */
export function comandosDeHerramienta(input: unknown): string[] {
  if (typeof input === 'string') return [input]
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return []
  const salida: string[] = []
  for (const clave of ['command', 'cmd', 'script', 'commands']) {
    const v = (input as Record<string, unknown>)[clave]
    if (typeof v === 'string') salida.push(v)
    else if (Array.isArray(v)) salida.push(...v.filter((x): x is string => typeof x === 'string'))
  }
  return salida
}
