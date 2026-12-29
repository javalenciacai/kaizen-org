// Tipos minimos para que la prueba que lee el README y recorre `src/` (con sus subdirectorios) compile sin depender de @types/node.
declare module 'node:fs' {
  export interface Dirent {
    name: string
    isDirectory(): boolean
  }
  export function readFileSync(ruta: URL | string, codificacion: 'utf8'): string
  export function readdirSync(ruta: URL | string, opciones: { withFileTypes: true }): Dirent[]
  export function existsSync(ruta: string): boolean
}

// Solo lo que usa `cli.ts`: `execFile` (sin shell), con tiempo maximo y buffer acotado.
declare module 'node:child_process' {
  export function execFile(
    archivo: string,
    args: string[],
    opciones: { timeout: number; maxBuffer: number; env: Record<string, string>; cwd?: string; windowsHide: boolean; encoding: 'utf8'; windowsVerbatimArguments?: boolean },
    llamada: (error: (Error & { killed?: boolean; code?: unknown; stderr?: unknown }) | null, stdout: string, stderr: string) => void
  ): { stdin?: { end(): void } | null }
}

// Solo el nombre del equipo, para rotular `Este Orca`.
declare module 'node:os' {
  export function hostname(): string
  export function homedir(): string
  export function tmpdir(): string
}

// Solo el separador de rutas, para localizar la configuracion de Claude Code.
declare module 'node:path' {
  export const sep: string
}
