// Pulso del metodo: las ultimas entregas publicadas de kaizen-org, empaquetadas con el plugin.
// Instantanea CONTIGUA anclada a notas reales del repo: la prueba `pulso` de worker.test.ts exige que estas entregas sean un tramo
// contiguo y en orden de los encabezados de CHANGELOG.md, que empieza en la primera de ellas, y que cada una tenga su nota en release-notes/.
// No exige que sea el tramo mas reciente: si kaizen-org publica versiones posteriores sin tocar el plugin, la prueba sigue pasando
// (el panel solo muestra el pulso de la version del plugin instalada). Una entrega alterada, desordenada o inventada si la hace fallar.

// Cada entrega es el encabezado EXACTO de su version en CHANGELOG.md: `vX.Y.Z · AAAA-MM-DD · titulo`.
export const ENTREGAS: readonly string[] = [
  'v0.5.20 · 2026-12-26 · Un solo PR abierto por repositorio',
  'v0.5.19 · 2026-12-25 · Ventanas de cuota, cierre de PTYs de revisión y balance de coordinación',
  'v0.5.18 · 2026-12-24 · Observabilidad externa de `dispatch_failed`, automatizaciones globales en carpeta neutra y verificación tras conflicto',
  'v0.5.17 · 2026-12-22 · Corte de bucles de validación, prechecks remotos y matriz de runtime',
  'v0.5.16 · 2026-12-21 · Cuota en ciclos largos, higiene del directorio temporal y auditoría contra la base remota',
  'v0.5.15 · 2026-12-20 · Conciliación de worktrees, escritor único y acuse explícito'
]

/** Version vigente de kaizen-org: la primera palabra de la entrega mas reciente. */
export const VERSION_VIGENTE: string = ENTREGAS[0]!.split(' ')[0]!
