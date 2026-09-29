import { describe, expect, it } from 'vitest'
import {
  PSEUDO_LANGUAGES,
  PSEUDO_LTR,
  PSEUDO_RTL,
  isPseudoLanguage,
  pseudoBundle,
  pseudoEnabled,
  pseudoText,
} from './pseudo'
import { directionFor } from './config'
import { enabledLocales, resolveLocale } from './localeRegistry'

/**
 * Etapa 5A.2 — the pseudo-locales are generated from the canonical EN bundles.
 * These tests pin the contract they must honour: real expansion, accented but
 * readable text, and absolute preservation of everything that is not prose —
 * interpolation, plural keys, markup, URLs, numbers, amounts and technical
 * tokens. They run against every one of the 20 physical namespaces.
 */
const enModules = import.meta.glob('./locales/en/*.ts', { eager: true, import: 'default' }) as Record<string, unknown>
const nsOf = (path: string) => path.replace(/.*\//, '').replace(/\.ts$/, '')
const EN_BY_NS = Object.fromEntries(Object.entries(enModules).map(([p, m]) => [nsOf(p), m]))

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out)
  return out
}
function keyPaths(obj: unknown, prefix = '', out: string[] = []): string[] {
  if (obj === null || typeof obj !== 'object') { out.push(prefix); return out }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) keyPaths(v, prefix ? `${prefix}.${k}` : k, out)
  return out
}

describe('pseudo-locale text transform', () => {
  it('accents the prose so it stays readable but obviously pseudo', () => {
    const out = pseudoText('Save changes', PSEUDO_LTR)
    expect(out).toContain('Şȧṽḗ ċħȧńġḗş')
    expect(out).not.toContain('Save')
    expect(out.startsWith('⟦')).toBe(true)
    expect(out.endsWith('⟧')).toBe(true)
  })

  it('expands text by roughly 30–40% across the whole EN corpus', () => {
    const all = Object.values(EN_BY_NS).flatMap((ns) => strings(ns))
    expect(all.length).toBeGreaterThan(1000)
    const source = all.reduce((n, s) => n + s.length, 0)
    const expanded = all.reduce((n, s) => n + pseudoText(s, PSEUDO_LTR).length, 0)
    const ratio = expanded / source - 1
    expect(ratio).toBeGreaterThanOrEqual(0.3)
    expect(ratio).toBeLessThanOrEqual(0.4)
  })

  it('expands every individual long string by at least a quarter', () => {
    const long = Object.values(EN_BY_NS).flatMap((ns) => strings(ns)).filter((s) => s.length >= 20)
    expect(long.length).toBeGreaterThan(100)
    for (const s of long) {
      expect(pseudoText(s, PSEUDO_LTR).length / s.length - 1, s).toBeGreaterThanOrEqual(0.25)
    }
  })

  it('marks pseudo-RTL as right-to-left (marker + direction)', () => {
    const out = pseudoText('Continue', PSEUDO_RTL)
    expect(out).toContain('‏') // RIGHT-TO-LEFT MARK
    expect(out).toContain('⟪')
    expect(out).toContain('⟫')
    expect(directionFor(PSEUDO_RTL)).toBe('rtl')
    expect(directionFor(PSEUDO_LTR)).toBe('ltr')
  })

  it('preserves interpolation placeholders exactly', () => {
    for (const tag of PSEUDO_LANGUAGES) {
      expect(pseudoText('Hi, {{name}}', tag)).toContain('{{name}}')
      expect(pseudoText('Step {{current}} of {{total}}', tag)).toContain('{{current}}')
      expect(pseudoText('Step {{current}} of {{total}}', tag)).toContain('{{total}}')
      expect(pseudoText('{{count}} items', tag)).toContain('{{count}}')
      expect(pseudoText('Processing: {{percent}}%', tag)).toContain('{{percent}}')
    }
  })

  it('preserves numbers, amounts, separators, currency codes and technical tokens', () => {
    const cases = [
      'JPEG, PNG or WebP · up to 12 MB',
      'Rate 1.234,56 RON',
      '-1,234.56 USD (-3%)',
      'IBAN MD24AG000225100013104168',
      'SHA-256 checksum',
      'CSV, OFX, QIF and CAMT',
      'Open https://example.com/help for more',
      '2026-07-25 14:30',
    ]
    for (const tag of PSEUDO_LANGUAGES) {
      for (const input of cases) {
        const out = pseudoText(input, tag)
        for (const token of input.match(/[A-Za-z]*\d[\w.,:%/-]*|\b[A-Z][A-Z0-9]+\b|https?:\/\/\S+/g) ?? []) {
          expect(out, `${input} → ${out}`).toContain(token)
        }
      }
    }
    // the minus sign and decimal separators survive untouched
    expect(pseudoText('-1,234.56 USD', PSEUDO_RTL)).toContain('-1,234.56')
  })

  it('never corrupts markup or nesting syntax', () => {
    for (const tag of PSEUDO_LANGUAGES) {
      expect(pseudoText('See <0>terms</0> first', tag)).toContain('<0>')
      expect(pseudoText('See <0>terms</0> first', tag)).toContain('</0>')
      expect(pseudoText('Total: $t(money:txn.amount)', tag)).toContain('$t(money:txn.amount)')
    }
  })
})

describe('pseudo-locale bundles', () => {
  it('covers all 21 physical namespaces with identical key paths', () => {
    const namespaces = Object.keys(EN_BY_NS)
    expect(namespaces.length).toBe(21)
    for (const [ns, bundle] of Object.entries(EN_BY_NS)) {
      for (const tag of PSEUDO_LANGUAGES) {
        const pseudo = pseudoBundle(bundle, tag)
        // Keys (and therefore i18next plural suffixes) are never touched.
        expect(keyPaths(pseudo).sort(), `${ns}/${tag} key drift`).toEqual(keyPaths(bundle).sort())
        const before = strings(bundle)
        const after = strings(pseudo)
        expect(after.length).toBe(before.length)
        for (const value of after) expect(value.length).toBeGreaterThan(0)
        // every value really was transformed
        expect(after.every((v, i) => v !== before[i])).toBe(true)
      }
    }
  })

  it('keeps plural-suffixed keys intact so i18next can still select a form', () => {
    const src = { items_one: '{{count}} item', items_other: '{{count}} items' }
    const out = pseudoBundle(src, PSEUDO_LTR)
    expect(Object.keys(out).sort()).toEqual(['items_one', 'items_other'])
    expect(out.items_one).toContain('{{count}}')
    expect(out.items_other).toContain('{{count}}')
  })
})

describe('pseudo-locale availability', () => {
  it('is enabled in dev/test but never a real UI language', () => {
    expect(pseudoEnabled).toBe(true) // vitest runs with DEV
    for (const tag of PSEUDO_LANGUAGES) {
      const entry = resolveLocale(tag)
      expect(entry, `${tag} must be registered`).not.toBeNull()
      expect(entry?.enabled, `${tag} must never be selectable`).toBe(false)
    }
  })

  it('is absent from the real language selector (only ro + en are enabled)', () => {
    const tags = enabledLocales().map((l) => l.tag)
    expect(tags).toEqual(['ro', 'en'])
    for (const tag of PSEUDO_LANGUAGES) expect(tags).not.toContain(tag)
  })

  it('is gated behind DEV / VITE_E2E in the source, so production cannot load it', async () => {
    const source = await import('./pseudo?raw').then((m) => (m as { default: string }).default)
    expect(source).toContain('import.meta.env.DEV')
    expect(source).toContain("import.meta.env.VITE_E2E === 'true'")
  })

  it('recognises pseudo tags and nothing else', () => {
    expect(isPseudoLanguage(PSEUDO_LTR)).toBe(true)
    expect(isPseudoLanguage(PSEUDO_RTL)).toBe(true)
    for (const real of ['ro', 'en', 'ar', 'he', null, undefined, '']) expect(isPseudoLanguage(real)).toBe(false)
  })
})
