import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/AuthProvider'
import { useProfile } from '@/features/profile/useProfile'
import { resolveLocale } from './localeRegistry'

/**
 * Etapa 5A.1 — makes `profile.locale` the single source of truth for the UI
 * language of a signed-in user. It lives INSIDE the AuthProvider (so it can read
 * the profile) and:
 *   - applies the saved locale once the profile is restored (no reload; the
 *     detector's localStorage cache keeps a returning user flash-free);
 *   - never touches country / fiscal residence / base currency / timezone;
 *   - on sign-out, drops the previous user's language and falls back to the
 *     browser preference (an enabled locale) so it never leaks between users.
 * It only ever switches to an ENABLED locale. Renders nothing.
 */
export function ProfileLanguageSync() {
  const { user } = useAuth()
  const profile = useProfile()
  const { i18n } = useTranslation()
  const savedLocale = profile.data?.locale ?? null
  const prevUser = useRef(user)

  // Apply the authenticated user's saved locale (base language drives the
  // dictionary; region variants like ro-MD are kept for Intl formatting).
  useEffect(() => {
    if (!user || !savedLocale) return
    const entry = resolveLocale(savedLocale)
    if (entry?.enabled && !i18n.language.toLowerCase().startsWith(entry.tag.toLowerCase())) {
      void i18n.changeLanguage(savedLocale)
    }
  }, [user, savedLocale, i18n])

  // On sign-out, revert to the browser preference (never keep the last user's).
  useEffect(() => {
    if (prevUser.current && !user) {
      const browser = typeof navigator !== 'undefined' ? navigator.language : 'en'
      const entry = resolveLocale(browser)
      void i18n.changeLanguage(entry?.enabled ? entry.tag : 'en')
    }
    prevUser.current = user
  }, [user, i18n])

  return null
}
