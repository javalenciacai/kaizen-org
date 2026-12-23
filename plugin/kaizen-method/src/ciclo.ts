// Definicion del Ciclo de Gobierno semanal que activa el comando de la paleta.

// Todo ciclo del metodo lleva este prefijo (el diario del bot y el semanal del plugin).
export const CICLO_PREFIJO = 'Kaizen ·'
export const CICLO_NOMBRE = 'Kaizen · Ciclo de Gobierno semanal'
export const CICLO_CLAVE = 'kaizen-method:ciclo-semanal:v1'
export const CICLO_AGENTE = 'antigravity'
export const CICLO_HORARIO = '0 8 * * 1'
export const CICLO_ZONA = 'America/Bogota'

export const CICLO_PROMPT = [
  'Ciclo de Gobierno Kaizen (cadencia semanal) de kaizen-org. Lee y sigue al pie de la letra: `KAIZEN.md` (Paso 1 micro-retrospectiva y Paso 3 Ciclo de Gobierno por senal acumulada), `ROLES.md`, `MATRIZ-AUTONOMIA.md`, `plantillas/kaizen-friccion.md`, `plantillas/brief.md` y `plantillas/veredicto.md`.',
  '',
  '1) SENAL DE ENTRADA (solo Items cerrados): lee `orca bot item list --all` y los comentarios de los Items cerrados desde el ultimo ciclo; reune las fricciones registradas. No inventes fricciones: si no hay ninguna registrada, no hay senal.',
  '2) SIN SENAL: no abras ramas ni crees PR. Responde UNA linea: "Ciclo Kaizen: sin senal nueva (N fricciones acumuladas, M sin resolver). Sin cambios." y termina.',
  '3) DEDUPLICA Y CONVERGE: agrupa por causa raiz, descarta el ruido puntual y respeta la regla anti-bucle.',
  '4) MEJORAS (maximo 1 a 3, de mayor retorno): rama propia desde `main`, commits atomicos, `python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` en verde, PR contra `main` y validacion ciega de OTRA familia sobre el head exacto. Solo integras con GO canonico vigente.',
  '5) RELEASE: si hubo cambios publicados, versiona y deja la nota de usuario final en `release-notes/`.',
  '6) LO QUE NO PUEDES HACER SIN EL OWNER: editar `SOUL.md` reales, crear o retirar bots, cambiar permisos de `MATRIZ-AUTONOMIA.md`, tocar credenciales o infraestructura, o cualquier operacion MUY ALTO. En ese caso PARA y escala en un Item en `Needs you`.',
  '7) SALIDA: resumen breve con fricciones por causa raiz, mejoras aplicadas o `sin_hallazgos`, version publicada y escalaciones. En tu memoria solo guardas el TRABAJO (reglas, lecciones, punteros), nunca datos de proyecto.'
].join('\n')
