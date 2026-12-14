// Tipos minimos para que la prueba que lee el README y recorre `src/` (con sus subdirectorios) compile sin depender de @types/node.
declare module 'node:fs' {
  export interface Dirent {
    name: string
    isDirectory(): boolean
  }
  export function readFileSync(ruta: URL | string, codificacion: 'utf8'): string
  export function readdirSync(ruta: URL | string, opciones: { withFileTypes: true }): Dirent[]
}
