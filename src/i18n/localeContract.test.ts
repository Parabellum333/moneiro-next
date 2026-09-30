import { describe, expect, it } from 'vitest'
import { agreedTagFor, fallbackChain, selectableTags } from './localeContract'

/** Gate 63 — one documented answer per ambiguous request. */
describe('locale reconciliation contract', () => {
  it('maps Norwegian variants to Bokmål', () => {
    expect(agreedTagFor('nn')).toBe('nb')
    expect(agreedTagFor('NN-NO')).toBe('nb')
    expect(agreedTagFor('no')).toBe('nb')
    expect(agreedTagFor('nb')).toBe('nb')
  })

  it('maps Arabic region variants to generic Arabic', () => {
    for (const tag of ['ar-SA', 'ar-EG', 'ar-AE', 'ar-MA']) {
      expect(agreedTagFor(tag)).toBe('ar')
    }
    expect(agreedTagFor('ar')).toBe('ar')
  })

  it('maps Hong Kong to Traditional, leaves the rest unmapped', () => {
    expect(agreedTagFor('zh-HK')).toBe('zh-TW')
    expect(agreedTagFor('zh-CN')).toBe('zh-CN')
    expect(agreedTagFor('yue')).toBeNull()
    expect(agreedTagFor('xx')).toBeNull()
    expect(agreedTagFor(null)).toBeNull()
  })

  it('keeps Latin American Spanish as its own entry', () => {
    expect(agreedTagFor('es-419')).toBe('es-419')
    expect(agreedTagFor('es-MX')).toBe('es-419')
  })

  it('builds cycle-safe fallback chains ending in English', () => {
    expect(fallbackChain('es-419')).toEqual(['es-419', 'es-ES', 'en'])
    expect(fallbackChain('pt-BR')).toEqual(['pt-BR', 'pt-PT', 'en'])
    expect(fallbackChain('ro')).toEqual(['ro', 'en'])
    expect(fallbackChain('en')).toEqual(['en'])
    expect(fallbackChain('xx')).toEqual(['en'])
  })

  it('selects only complete, validated locales', () => {
    expect([...selectableTags()].sort()).toEqual(['en', 'ro'])
  })
})
