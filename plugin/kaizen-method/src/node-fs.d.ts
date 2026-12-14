// Tipos minimos para que la prueba que lee el README compile sin depender de @types/node.
declare module 'node:fs' {
  export function readFileSync(ruta: URL | string, codificacion: 'utf8'): string
}
