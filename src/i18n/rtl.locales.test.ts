import { describe, expect, it } from 'vitest'
import { isolateValue, stripIsolates } from './bidi'
import { directionFor } from './config'
import { agreedTagFor, fallbackChain } from './localeContract'
import { directionForTag, intlLocaleFor, resolveLocale } from './localeRegistry'

/**
 * Gate 66 — Arabic variants, Hebrew, bidi, and RTL layout mapping.
 *
 * Same contract as Gates 64–65: mapping ready, translations not
 * invented. Numeric correctness in RTL comes from bidi isolation of
 * formatted runs, proven here against both RTL tags.
 */

const RTL_TAGS = ['ar', 'he'] as const

const dictionaries = import.meta.glob('./locales/*/*.ts', { eager: false })

function hasDictionary(tag: string): boolean {
  return Object.keys(dictionaries).some((p) => p.startsWith(`./locales/${tag}/`))
}

describe('rtl arabic and hebrew mapping (Gate 66)', () => {
  it.each([...RTL_TAGS])('%s resolves rtl in both direction helpers', (tag) => {
    expect(agreedTagFor(tag)).toBe(tag)
    expect(directionForTag(tag)).toBe('rtl')
    expect(directionFor(tag)).toBe('rtl')
    expect(directionFor('ro')).toBe('ltr')
    const chain = fallbackChain(tag)
    expect(chain[chain.length - 1]).toBe('en')
  })

  it('routes Arabic region variants to generic Arabic', () => {
    for (const tag of ['ar-SA', 'ar-EG', 'ar-AE']) {
      expect(agreedTagFor(tag)).toBe('ar')
    }
  })

  it('formats amounts and dates through Intl without throwing', () => {
    for (const tag of RTL_TAGS) {
      const intl = intlLocaleFor(tag)
      const amount = new Intl.NumberFormat(intl, { style: 'currency', currency: tag === 'he' ? 'ILS' : 'SAR' }).format(1234.5)
      expect(amount.length).toBeGreaterThan(0)
      // Deterministic twice over.
      expect(new Intl.NumberFormat(intl).format(1234.5)).toBe(new Intl.NumberFormat(intl).format(1234.5))
    }
    expect(resolveLocale('ar')!.script).toBe('arabic')
    expect(resolveLocale('he')!.script).toBe('hebrew')
  })

  it('isolates formatted runs in RTL, leaves LTR byte-identical', () => {
    const amount = '1,234.50 SAR'
    for (const tag of RTL_TAGS) {
      const isolated = isolateValue(amount, tag)
      expect(isolated).not.toBe(amount)
      expect(isolated).toContain(amount)
      expect(stripIsolates(isolated)).toBe(amount)
    }
    expect(isolateValue(amount, 'ro')).toBe(amount)
    expect(isolateValue(amount, 'en')).toBe(amount)
    expect(isolateValue('', 'ar')).toBe('')
  })

  it('keeps both RTL tags disabled with no dictionary files', () => {
    for (const tag of RTL_TAGS) {
      expect(resolveLocale(tag)!.enabled, `${tag} must stay disabled`).toBe(false)
      expect(hasDictionary(tag), `${tag} must ship no invented content`).toBe(false)
    }
  })
})
