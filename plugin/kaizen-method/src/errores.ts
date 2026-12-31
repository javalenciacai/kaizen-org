// Contrato de errores del plugin: categorias CERRADAS con mensaje fijo, definidas aqui y en ningun otro sitio.
//
// Ningun registro, panel ni retorno incluye el texto de una excepcion, su codigo externo (errno u otro), rutas, nombres de
// archivo ni valores. La categoria se deduce de la CLASE del fallo en el sitio de captura (donde ocurrio y que clase lo lanzo),
// nunca del mensaje. No hay saneador de texto libre: el texto libre no entra.

export const MENSAJES_ERROR = {
  lectura_fallida: 'la lectura fallo',
  almacenamiento_fallido: 'el almacenamiento fallo',
  lista_ilegible: 'la lista no se pudo leer',
  tiempo_agotado: 'tiempo de espera agotado',
  consulta_fallida: 'la consulta fallo',
  accion_fallida: 'la accion fallo',
  cli_no_disponible: 'el CLI de Orca no está disponible en este equipo',
  cli_lanzamiento: 'no se pudo lanzar el CLI de Orca',
  cli_salida: 'el CLI de Orca terminó con error',
  cli_respuesta: 'el CLI de Orca devolvió una respuesta que no es JSON',
  cli_sin_respuesta: 'el CLI de Orca no respondió',
  cli_rechazado: 'consulta rechazada por el CLI',
  cli_sin_runtime: 'Orca no está disponible',
  cli_inalcanzable: 'nodo no alcanzable',
  cli_sin_acceso: 'acceso no autorizado',
  cli_argumento: 'argumento rechazado por el CLI',
  cli_identificador: 'identificador de servidor no válido'
} as const

export type CategoriaError = keyof typeof MENSAJES_ERROR

/** Error con categoria cerrada: su mensaje es siempre el fijo de la categoria. */
export class ErrorCategoria extends Error {
  constructor(readonly categoria: CategoriaError) {
    super(MENSAJES_ERROR[categoria])
  }
}

/** Categoria de un fallo por su clase (`ErrorCategoria`); cualquier otro fallo cae en la categoria del sitio de captura. */
export function categoriaDe(error: unknown, porDefecto: CategoriaError): CategoriaError {
  return error instanceof ErrorCategoria ? error.categoria : porDefecto
}

/** Texto fijo de un fallo para un registro o un panel: `contexto` es siempre un literal del sitio de captura. */
export function textoDeFallo(contexto: string, error: unknown, porDefecto: CategoriaError): string {
  return `${contexto}: ${MENSAJES_ERROR[categoriaDe(error, porDefecto)]}`
}
