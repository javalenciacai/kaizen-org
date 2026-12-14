// Tipos minimos para que la prueba que lee el README y recorre `src/` compile sin depender de @types/node.
declare module 'node:fs' {
  export function readFileSync(ruta: URL | string, codificacion: 'utf8'): string
  export function readdirSync(ruta: URL | string): string[]
}
