import { describe, expect, it } from 'vitest'
import { agreedTagFor, fallbackChain } from './localeContract'
import { directionForTag, intlLocaleFor, resolveLocale } from './localeRegistry'

/**
 * Gate 64 — western and nordic mapping with dictionary and QA contracts.
 *
 * No translations are invented here: every locale below stays disabled
 * (out of the selector) with zero dictionary files. The contract proves
 * the mapping is ready — resolution, fallback, direction, Intl support —
 * so enabling a locale later needs only validated dictionaries.
 */

const WESTERN_NORDIC = ['de', 'fr', 'it', 'nl', 'da', 'fi', 'sv', 'nb'] as const

const dictionaries = import.meta.glob('./locales/*/*.ts', { eager: false })

function hasDictionary(tag: string): boolean {
  return Object.keys(dictionaries).some((p) => p.startsWith(`./locales/${tag}/`))
}

describe('western and nordic locale mapping (Gate 64)', () => {
  it.each([...WESTERN_NORDIC])(
    '%s resolves with an English-ending fallback chain',
    (tag) => {
      expect(agreedTagFor(tag)).not.toBeNull()
      const chain = fallbackChain(tag)
      expect(chain[chain.length - 1]).toBe('en')
      expect(directionForTag(tag)).toBe('ltr')
    },
  )

  it('maps Norwegian requests to Bokmål, never invents Nynorsk', () => {
    expect(agreedTagFor('no')).toBe('nb')
    expect(agreedTagFor('nn')).toBe('nb')
    expect(hasDictionary('nn')).toBe(false)
  })

  it('formats numbers, currency, and dates through Intl without throwing', () => {
    for (const tag of WESTERN_NORDIC) {
      const intl = intlLocaleFor(tag)
      const amount = new Intl.NumberFormat(intl, { style: 'currency', currency: 'EUR' }).format(1234.5)
      expect(amount.length).toBeGreaterThan(0)
      const date = new Intl.DateTimeFormat(intl, { dateStyle: 'medium' }).format(new Date('2026-09-01T00:00:00Z'))
      expect(date.length).toBeGreaterThan(0)
      // Deterministic: the same input formats identically twice.
      expect(new Intl.NumberFormat(intl).format(1234.5)).toBe(new Intl.NumberFormat(intl).format(1234.5))
    }
  })

  it('keeps every Gate 64 locale disabled with no dictionary files', () => {
    for (const tag of WESTERN_NORDIC) {
      expect(resolveLocale(tag)!.enabled, `${tag} must stay disabled`).toBe(false)
      expect(hasDictionary(tag), `${tag} must ship no invented translations`).toBe(false)
    }
  })
})
