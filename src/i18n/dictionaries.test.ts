import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 5A.1d — the legacy `translation` monolith is gone; every string now lives
 * in a physical per-namespace file under locales/<lng>/<ns>.ts. This loads them all
 * (no hand-maintained import list) and enforces, per namespace: exact EN/RO key
 * parity, no duplicates, and non-empty terminals. EN is the canonical contract.
 */
const enModules = import.meta.glob('./locales/en/*.ts', { eager: true, import: 'default' }) as Record<string, unknown>
const roModules = import.meta.glob('./locales/ro/*.ts', { eager: true, import: 'default' }) as Record<string, unknown>

const nsOf = (path: string) => path.replace(/.*\//, '').replace(/\.ts$/, '')
const enByNs = Object.fromEntries(Object.entries(enModules).map(([p, m]) => [nsOf(p), m]))
const roByNs = Object.fromEntries(Object.entries(roModules).map(([p, m]) => [nsOf(p), m]))

function keyPaths(obj: unknown, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object') return [prefix]
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => keyPaths(v, prefix ? `${prefix}.${k}` : k))
}
function values(obj: unknown): string[] {
  if (obj === null || typeof obj !== 'object') return [String(obj)]
  return Object.values(obj as Record<string, unknown>).flatMap(values)
}

describe('i18n namespaces (physical, no legacy monolith) — parity per namespace', () => {
  it('EN and RO expose exactly the same set of namespace files', () => {
    expect(Object.keys(roByNs).sort()).toEqual(Object.keys(enByNs).sort())
    // sanity: the full set migrated across 5A.1b–5A.1d is present
    for (const ns of ['common', 'navigation', 'errors', 'accessibility', 'pwa', 'auth', 'onboarding', 'settings', 'money', 'planning', 'debts', 'savings', 'receipts', 'reconciliation', 'documents', 'reports', 'ai', 'help', 'dev']) {
      expect(Object.keys(enByNs), `missing namespace ${ns}`).toContain(ns)
    }
  })

  for (const ns of Object.keys(enByNs).sort()) {
    it(`${ns}: EN and RO have exactly the same keys, all non-empty, no duplicates`, () => {
      const enKeys = keyPaths(enByNs[ns]).sort()
      const roKeys = keyPaths(roByNs[ns]).sort()
      expect(roKeys, `${ns} key mismatch`).toEqual(enKeys)
      expect(new Set(enKeys).size).toBe(enKeys.length)
      for (const v of values(enByNs[ns])) expect(v.length).toBeGreaterThan(0)
      for (const v of values(roByNs[ns])) expect(v.length).toBeGreaterThan(0)
    })
  }

  it('EN and RO differ (real translations) for sample keys across namespaces', () => {
    const val = (m: unknown, k: string) => (m as Record<string, string>)[k]
    expect(val(enByNs.common, 'save')).not.toBe(val(roByNs.common, 'save'))
    expect(val(enByNs.reconciliation, 'title')).not.toBe(val(roByNs.reconciliation, 'title'))
    expect(val(enByNs.help, 'title')).not.toBe(val(roByNs.help, 'title'))
  })
})

// Micro-etapa 5B.4 (F-07) — `debts:debt.payLater` was a placeholder for the
// unbuilt debt-payment flow ("coming soon, use a manual transfer"); the real
// payment-recording UI (`debts:debtPay.*`, driven by `record_debt_payment`)
// has since shipped and the key was never rewired to it, leaving it dead.
describe('F-07 — debts:debt.payLater is fully removed', () => {
  it('is absent from both EN and RO (parity holds — neither locale kept it)', () => {
    expect(enByNs.debts).not.toHaveProperty('debt.payLater')
    expect(roByNs.debts).not.toHaveProperty('debt.payLater')
    // The parity test above already re-confirms this per-run: if only one
    // locale had dropped it, the generic "same keys" check for `debts` would
    // fail on its own.
  })

  it('has no surviving runtime reference anywhere in the source tree', () => {
    function walk(dir: string, out: string[] = []): string[] {
      let entries: string[]
      try {
        entries = readdirSync(dir)
      } catch {
        return out
      }
      for (const name of entries) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) {
          walk(p, out)
        } else if (/\.(ts|tsx)$/.test(p) && !p.endsWith('dictionaries.test.ts')) {
          out.push(p)
        }
      }
      return out
    }
    const offenders = walk('src')
      .filter((f) => readFileSync(f, 'utf8').includes('payLater'))
      .map((f) => f.replace(/\\/g, '/'))
    expect(offenders, `payLater still referenced in:\n${offenders.join('\n')}`).toEqual([])
  })
})
