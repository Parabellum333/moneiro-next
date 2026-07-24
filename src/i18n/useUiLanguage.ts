import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useProfile, useUpdateProfile } from '@/features/profile/useProfile'
import { enabledLocales, resolveLocale } from './localeRegistry'

/**
 * Etapa 5A — the UI-language switch primitive. After sign-in `profile.locale` is
 * the source of truth; changing the language persists there and the UI updates
 * WITHOUT a reload. If the save fails it reverts to the previous language. It
 * touches ONLY the locale — never the country, fiscal residence, base currency
 * or timezone (those are independent profile axes).
 */
export interface UiLanguageOption {
  value: string
  /** The language's own name (e.g. "Română"). */
  label: string
}

export function useUiLanguage() {
  const { i18n } = useTranslation()
  const profile = useProfile()
  const updateProfile = useUpdateProfile()

  /** Only complete, validated locales appear — incomplete ones stay hidden. */
  const options: UiLanguageOption[] = enabledLocales().map((l) => ({ value: l.tag, label: l.nativeName }))

  // The active UI language, reconciled with the saved locale where present.
  const current = resolveLocale(profile.data?.locale ?? i18n.language)?.tag ?? 'en'

  const setLanguage = useCallback(
    (tag: string) => {
      const entry = resolveLocale(tag)
      if (!entry || !entry.enabled) return // never switch to an incomplete language
      const previous = i18n.language
      // Update the UI immediately (no reload)…
      void i18n.changeLanguage(entry.tag)
      // …then persist ONLY the locale; revert the UI if the save fails.
      updateProfile.mutate(
        { locale: entry.tag },
        { onError: () => void i18n.changeLanguage(previous) },
      )
    },
    [i18n, updateProfile],
  )

  return { current, options, setLanguage, isPending: updateProfile.isPending }
}
