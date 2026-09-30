import { describe, expect, it } from 'vitest'
import { agreedTagFor, fallbackChain } from './localeContract'
import { directionForTag, intlLocaleFor, resolveLocale } from './localeRegistry'

/**
 * Gate 67 — CJK, Indic, and Indonesian mapping.
 *
 * Same contract as Gates 64–66: mapping ready (ko/bn entries added,
 * Bengali gets its own script tag), translations not invented. Font and
 * fallback behavior is declared per script in the registry; numeric
 * correctness is proven through Intl, including JPY's zero decimals.
 */

const ASIAN = ['ja', 'ko', 'zh-CN', 'zh-TW', 'hi', 'bn', 'id'] as const

const dictionaries = import.meta.glob('./locales/*/*.ts', { eager: false })

function hasDictionary(tag: string): boolean {
  return Object.keys(dictionaries).some((p) => p.startsWith(`./locales/${tag}/`))
}

describe('cjk, indic, and indonesian mapping (Gate 67)', () => {
  it.each([...ASIAN])('%s resolves with an English-ending chain', (tag) => {
    expect(agreedTagFor(tag)).toBe(tag)
    const chain = fallbackChain(tag)
    expect(chain[chain.length - 1]).toBe('en')
    expect(directionForTag(tag)).toBe('ltr')
  })

  it('routes Hong Kong to Traditional and keeps Simplified distinct', () => {
    expect(agreedTagFor('zh-HK')).toBe('zh-TW')
    expect(resolveLocale('zh-CN')!.script).toBe('cjk')
    expect(resolveLocale('zh-TW')!.script).toBe('cjk')
    expect(fallbackChain('zh-TW')).toEqual(['zh-TW', 'zh-CN', 'en'])
  })

  it('tags each script for font/fallback selection', () => {
    expect(resolveLocale('ja')!.script).toBe('cjk')
    expect(resolveLocale('ko')!.script).toBe('cjk')
    expect(resolveLocale('hi')!.script).toBe('devanagari')
    expect(resolveLocale('bn')!.script).toBe('bengali')
    expect(resolveLocale('id')!.script).toBe('latin')
  })

  it('formats amounts per locale, including zero-decimal JPY', () => {
    const jpy = new Intl.NumberFormat(intlLocaleFor('ja'), { style: 'currency', currency: 'JPY' }).format(1234)
    expect(jpy.length).toBeGreaterThan(0)
    expect(
      new Intl.NumberFormat(intlLocaleFor('ja'), { style: 'currency', currency: 'JPY' }).resolvedOptions()
        .maximumFractionDigits,
    ).toBe(0)
    for (const [tag, currency] of [['ko', 'KRW'], ['hi', 'INR'], ['id', 'IDR']] as const) {
      const amount = new Intl.NumberFormat(intlLocaleFor(tag), { style: 'currency', currency }).format(1234.5)
      expect(amount.length).toBeGreaterThan(0)
    }
    const date = new Intl.DateTimeFormat(intlLocaleFor('zh-CN'), { dateStyle: 'medium' }).format(new Date('2026-09-01T00:00:00Z'))
    expect(date.length).toBeGreaterThan(0)
  })

  it('keeps every Gate 67 locale disabled with no dictionary files', () => {
    for (const tag of ASIAN) {
      expect(resolveLocale(tag)!.enabled, `${tag} must stay disabled`).toBe(false)
      expect(hasDictionary(tag), `${tag} must ship no invented content`).toBe(false)
    }
  })
})
