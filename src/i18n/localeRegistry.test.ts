import { describe, expect, it } from 'vitest'
import { LOCALES, directionForTag, enabledLocales, intlLocaleFor, resolveLocale } from './localeRegistry'
import { PSEUDO_LANGUAGES } from './pseudo'
import { OCR_LANGUAGES } from '@/features/receipts/ocr/languages'

describe('locale registry (Etapa 5A foundation)', () => {
  it('uses canonical, de-duplicated BCP-47 tags', () => {
    const tags = LOCALES.map((l) => l.tag)
    expect(new Set(tags).size).toBe(tags.length) // no duplicates
    // Region variants use correct tags; no non-canonical base duplicates.
    expect(tags).toEqual(expect.arrayContaining(['pt-PT', 'pt-BR', 'es-ES', 'es-419', 'zh-CN', 'zh-TW', 'nb', 'ar', 'he', 'ja', 'hi', 'id']))
    expect(tags).not.toContain('no') // 'nb' is the supported Norwegian, not 'no'
    for (const tag of tags) {
      // A real language is a 2-letter ISO-639-1 tag with an optional region;
      // the only 3-letter tags allowed are the dev-only pseudo-locales, which
      // must sit in the BCP-47 private-use range qaa–qtz (Etapa 5A.2).
      if (PSEUDO_LANGUAGES.includes(tag as (typeof PSEUDO_LANGUAGES)[number])) {
        expect(tag, `${tag} must be a private-use subtag`).toMatch(/^q[a-t][a-z]$/)
      } else {
        expect(tag).toMatch(/^[a-z]{2}(-[A-Za-z0-9]+)?$/)
      }
    }
  })

  it('enables ONLY ro and en in 5A (others registered but hidden)', () => {
    expect(enabledLocales().map((l) => l.tag).sort()).toEqual(['en', 'ro'])
    expect(LOCALES.length).toBeGreaterThan(20) // the full foundation is registered
  })

  it('is reconciled with the 4B OCR registry (every OCR code has a locale entry)', () => {
    for (const o of OCR_LANGUAGES) {
      if (o.code === 'no') continue // legacy alias of nb
      expect(resolveLocale(o.code), `OCR code ${o.code} missing from locale registry`).not.toBeNull()
    }
    // The enabled locales carry their Tesseract code.
    expect(resolveLocale('ro')!.ocr).toBe('ron')
    expect(resolveLocale('en')!.ocr).toBe('eng')
  })

  it('marks the RTL scripts and their direction', () => {
    expect(directionForTag('ar')).toBe('rtl')
    expect(directionForTag('he')).toBe('rtl')
    expect(directionForTag('ro')).toBe('ltr')
    expect(directionForTag('ja')).toBe('ltr')
    expect(resolveLocale('ar')!.dir).toBe('rtl')
  })

  it('resolves region variants to a base and unknown tags to null', () => {
    expect(resolveLocale('de-CH')!.tag).toBe('de') // base fallback
    expect(resolveLocale('ro-MD')!.tag).toBe('ro')
    expect(resolveLocale('xx')).toBeNull()
    expect(intlLocaleFor('de')).toBe('de-DE')
    expect(intlLocaleFor('unknown')).toBe('unknown')
  })

  it('keeps suggestions (regions/currencies) as hints, separate from the locale itself', () => {
    const ro = resolveLocale('ro')!
    expect(ro.regions).toContain('MD')
    expect(ro.currencies).toContain('MDL') // a suggestion only — never auto-applied
    expect(ro.fallback).toBe('en')
  })
})
