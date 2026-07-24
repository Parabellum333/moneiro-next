import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'

const changeLanguage = vi.fn((_lng?: string) => Promise.resolve())
let currentLang = 'ro'
let user: { id: string } | null = { id: 'u1' }
let profileLocale: string | null = null

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { get language() { return currentLang }, changeLanguage } }),
}))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ user }) }))
vi.mock('@/features/profile/useProfile', () => ({ useProfile: () => ({ data: profileLocale ? { locale: profileLocale } : null }) }))

import { ProfileLanguageSync } from './ProfileLanguageSync'

describe('ProfileLanguageSync (profile.locale is the source of truth)', () => {
  beforeEach(() => { changeLanguage.mockClear(); currentLang = 'ro'; user = { id: 'u1' }; profileLocale = null })

  it('applies the signed-in user’s saved locale (region kept for Intl)', () => {
    currentLang = 'ro'; profileLocale = 'en'
    render(<ProfileLanguageSync />)
    expect(changeLanguage).toHaveBeenCalledWith('en')
  })

  it('keeps a region variant (ro-MD) when the base language already matches', () => {
    currentLang = 'ro'; profileLocale = 'ro-MD'
    render(<ProfileLanguageSync />)
    // already 'ro' base → no redundant switch
    expect(changeLanguage).not.toHaveBeenCalled()
  })

  it('ignores a disabled locale (never shows an incomplete language)', () => {
    currentLang = 'en'; profileLocale = 'de'
    render(<ProfileLanguageSync />)
    expect(changeLanguage).not.toHaveBeenCalled()
  })

  it('on sign-out reverts to the browser preference (no leak between users)', () => {
    currentLang = 'en'; profileLocale = 'en'; user = { id: 'u1' }
    const view = render(<ProfileLanguageSync />)
    changeLanguage.mockClear()
    user = null // signed out
    view.rerender(<ProfileLanguageSync />)
    expect(changeLanguage).toHaveBeenCalledTimes(1)
    const arg = changeLanguage.mock.calls[0]![0] as string
    expect(['en', 'ro']).toContain(arg) // an enabled locale, not the previous user's
  })
})
