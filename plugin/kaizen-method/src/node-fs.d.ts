// Tipos minimos para que la prueba que lee el README y recorre `src/` (con sus subdirectorios) compile sin depender de @types/node.
declare module 'node:fs' {
  export interface Dirent {
    name: string
    isDirectory(): boolean
  }
  export function readFileSync(ruta: URL | string, codificacion: 'utf8'): string
  export function readdirSync(ruta: URL | string, opciones: { withFileTypes: true }): Dirent[]
  export function existsSync(ruta: string): boolean
  export const constants: { O_RDONLY: number; O_NOFOLLOW?: number; O_NONBLOCK?: number }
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
  export function join(...partes: string[]): string
}

// Solo lo que usa `mcpsio.ts` para recorrer y leer por bloques el historial local de Claude Code sin bloquear el worker.
declare module 'node:fs/promises' {
  export interface DirentAsync {
    name: string
    isDirectory(): boolean
    isFile(): boolean
    isSymbolicLink(): boolean
  }
  export interface StatNodeBig {
    size: bigint
    mtimeMs: bigint
    dev: bigint
    ino: bigint
    nlink: bigint
    isSymbolicLink(): boolean
    isFile(): boolean
  }
  export function readdir(ruta: string, opciones: { withFileTypes: true }): Promise<DirentAsync[]>
  export function lstat(ruta: string, opciones: { bigint: true }): Promise<StatNodeBig>
  export function realpath(ruta: string): Promise<string>
  export function open(ruta: string, banderas: number): Promise<{ fd: number; stat(opciones: { bigint: true }): Promise<StatNodeBig>; read(buffer: Uint8Array, desplazamiento: number, largo: number, posicion: number): Promise<{ bytesRead: number }>; close(): Promise<void> }>
}
