import { describe, expect, it } from 'vitest'
import {
  directionFor,
  isSupportedLanguage,
  localeFor,
  defaultCurrencyFor,
} from './config'

describe('locale configuration', () => {
  it('detects supported languages', () => {
    expect(isSupportedLanguage('ro')).toBe(true)
    expect(isSupportedLanguage('en')).toBe(true)
    expect(isSupportedLanguage('zz')).toBe(false)
  })

  it('maps direction, including future RTL languages', () => {
    expect(directionFor('ro')).toBe('ltr')
    expect(directionFor('en')).toBe('ltr')
    expect(directionFor('ar')).toBe('rtl')
  })

  it('exposes BCP-47 locales and default currencies', () => {
    expect(localeFor('ro')).toBe('ro-RO')
    expect(defaultCurrencyFor('ro')).toBe('RON')
    expect(defaultCurrencyFor('en')).toBe('USD')
  })
})
