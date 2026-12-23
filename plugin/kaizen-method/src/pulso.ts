// Pulso del metodo: las ultimas entregas publicadas de kaizen-org, empaquetadas con el plugin.
// Fuente verificable: la prueba `pulso` de worker.test.ts lo compara con los encabezados de CHANGELOG.md
// y con release-notes/. Si el repo publica una version nueva y este modulo no se actualiza, esa prueba falla.

// Cada entrega es el encabezado EXACTO de su version en CHANGELOG.md: `vX.Y.Z · AAAA-MM-DD · titulo`.
export const ENTREGAS: readonly string[] = [
  'v0.5.17 · 2026-12-22 · Corte de bucles de validación, prechecks remotos y matriz de runtime',
  'v0.5.16 · 2026-12-21 · Cuota en ciclos largos, higiene del directorio temporal y auditoría contra la base remota',
  'v0.5.15 · 2026-12-20 · Conciliación de worktrees, escritor único y acuse explícito'
]

/** Version vigente de kaizen-org: la primera palabra de la entrega mas reciente. */
export const VERSION_VIGENTE: string = ENTREGAS[0]!.split(' ')[0]!
