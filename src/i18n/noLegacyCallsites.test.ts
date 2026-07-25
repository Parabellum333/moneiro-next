import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 5A.1c guard — no migrated root may still be called in the old flat form
 * (`t('finance.x')`, `tk(t, 'planning.y')`, `` t(`today.z`) `` …). The financial
 * modules now live in physical namespaces (money/planning/debts/savings) and the
 * shared bits in common, so every call-site MUST use `namespace:key`. This scan
 * walks the real source and fails on any surviving legacy i18n call.
 */
// Every root that ever lived in the legacy monolith. `app` is intentionally
// excluded: its i18n keys were dropped (unused), and the only surviving `app.*`
// strings are Postgres session vars (`current_setting('app.recon_ctx')`), which
// are not i18n calls and must not be rewritten.
const MIGRATED_ROOTS = [
  'household', 'today', 'categories', 'finance', 'fx', 'plans', 'planning',
  'language', 'config', 'placeholders', 'help', 'reconciliation', 'receipts', 'dev',
]
// A legacy call is one of the i18n entry points immediately followed by a quoted
// key that starts with a migrated root + '.'. Table names (`.from('categories')`),
// query keys (`['categories']`) and route paths (`path: 'today'`) never match.
const CALL = new RegExp(
  String.raw`(?:\bt\(|\bi18n\.t\(|\btk\(\s*t\s*,|\bopt\(\s*t\s*,|\bas)\s*['"\`](` +
    MIGRATED_ROOTS.join('|') +
    String.raw`)\.`,
  'g',
)

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
  }
  return out
}

describe('no legacy i18n call-sites (5A.1c)', () => {
  it('every migrated key is called as `namespace:key`, never the old flat form', () => {
    const SRC = resolve(process.cwd(), 'src')
    const offenders: string[] = []
    for (const file of walk(SRC)) {
      const rel = file.replace(/\\/g, '/').replace(/.*\/src\//, 'src/')
      // The i18n folder holds the dictionaries + these guards (root names as data).
      if (rel.startsWith('src/i18n/')) continue
      const src = readFileSync(file, 'utf8')
      const matches = src.match(CALL)
      if (matches) offenders.push(`${rel}: ${[...new Set(matches)].join(', ')}`)
    }
    expect(offenders, `legacy i18n call-sites found:\n${offenders.join('\n')}`).toEqual([])
  })
})
