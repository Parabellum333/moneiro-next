import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'

const changeLanguage = vi.fn(() => Promise.resolve())
let currentLang = 'ro'
const mutate = vi.fn()
let profileLocale: string | null = 'ro'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { get language() { return currentLang }, changeLanguage } }),
}))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { locale: profileLocale } }),
  useUpdateProfile: () => ({ mutate, isPending: false }),
}))

import { useUiLanguage } from './useUiLanguage'

describe('useUiLanguage (persisted switch, axis separation)', () => {
  beforeEach(() => { changeLanguage.mockClear(); mutate.mockClear(); currentLang = 'ro'; profileLocale = 'ro' })

  it('offers only the enabled locales (ro, en)', () => {
    const { result } = renderHook(() => useUiLanguage())
    expect(result.current.options.map((o) => o.value).sort()).toEqual(['en', 'ro'])
    expect(result.current.options.find((o) => o.value === 'ro')!.label).toBe('Română')
  })

  it('switches the UI immediately and persists ONLY the locale', () => {
    const { result } = renderHook(() => useUiLanguage())
    result.current.setLanguage('en')
    expect(changeLanguage).toHaveBeenCalledWith('en') // no reload
    expect(mutate).toHaveBeenCalledTimes(1)
    const [patch] = mutate.mock.calls[0]!
    expect(patch).toEqual({ locale: 'en' }) // country/fiscal/currency/timezone untouched
  })

  it('never switches to an incomplete (disabled) language', () => {
    const { result } = renderHook(() => useUiLanguage())
    result.current.setLanguage('de') // registered but not enabled in 5A
    expect(changeLanguage).not.toHaveBeenCalled()
    expect(mutate).not.toHaveBeenCalled()
  })

  it('reverts the UI language if the profile save fails', () => {
    currentLang = 'ro'
    const { result } = renderHook(() => useUiLanguage())
    result.current.setLanguage('en')
    const [, opts] = mutate.mock.calls[0]!
    changeLanguage.mockClear()
    ;(opts as { onError: () => void }).onError()
    expect(changeLanguage).toHaveBeenCalledWith('ro') // reverted to the previous language
  })
})
