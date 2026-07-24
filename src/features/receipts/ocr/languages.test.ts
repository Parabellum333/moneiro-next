import { describe, expect, it } from 'vitest'
import { OCR_LANGUAGES, resolveOcrLanguage, suggestOcrLanguage, tesseractLangsFor } from './languages'

describe('OCR language registry', () => {
  it('maps every required code to the correct Tesseract code', () => {
    const expected: Record<string, string> = {
      ro: 'ron', en: 'eng', fr: 'fra', de: 'deu', it: 'ita', sv: 'swe', nb: 'nor', no: 'nor',
      fi: 'fin', tr: 'tur', 'pt-PT': 'por', 'pt-BR': 'por', 'es-ES': 'spa', 'es-419': 'spa',
      pl: 'pol', cs: 'ces', el: 'ell', ar: 'ara', he: 'heb', ja: 'jpn', 'zh-CN': 'chi_sim',
      'zh-TW': 'chi_tra', id: 'ind', hi: 'hin',
    }
    for (const [code, tess] of Object.entries(expected)) {
      expect(resolveOcrLanguage(code)?.tesseract, code).toBe(tess)
    }
  })

  it('marks Arabic and Hebrew as RTL and CJK/Latin correctly', () => {
    expect(resolveOcrLanguage('ar')?.rtl).toBe(true)
    expect(resolveOcrLanguage('he')?.rtl).toBe(true)
    expect(resolveOcrLanguage('ro')?.rtl).toBe(false)
    expect(resolveOcrLanguage('ja')?.script).toBe('cjk')
    expect(resolveOcrLanguage('ro')?.script).toBe('latin')
  })

  it('resolves region variants down to a base language', () => {
    expect(resolveOcrLanguage('es-MX')?.tesseract).toBe('spa')
    expect(resolveOcrLanguage('EN')?.tesseract).toBe('eng')
    expect(resolveOcrLanguage('zz')).toBeNull()
  })

  it('combines English with Latin scripts only, never duplicating English', () => {
    const ro = resolveOcrLanguage('ro')!
    expect(tesseractLangsFor(ro, true)).toEqual(['ron', 'eng'])
    expect(tesseractLangsFor(ro, false)).toEqual(['ron'])
    const en = resolveOcrLanguage('en')!
    expect(tesseractLangsFor(en, true)).toEqual(['eng']) // no eng+eng
    const ja = resolveOcrLanguage('ja')!
    expect(tesseractLangsFor(ja, true)).toEqual(['jpn']) // CJK not combined
    const ar = resolveOcrLanguage('ar')!
    expect(tesseractLangsFor(ar, true)).toEqual(['ara'])
  })

  it('suggests a language from the profile locale, then UI, then English', () => {
    expect(suggestOcrLanguage('ro-RO', 'en').tesseract).toBe('ron')
    expect(suggestOcrLanguage(null, 'ro').tesseract).toBe('ron')
    expect(suggestOcrLanguage(null, 'zz').tesseract).toBe('eng')
  })

  it('has no duplicate display codes', () => {
    const codes = OCR_LANGUAGES.map((l) => l.code)
    expect(new Set(codes).size).toBe(codes.length)
  })
})
