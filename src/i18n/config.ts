/**
 * Central language, locale and direction configuration.
 * Adding a language means: register it here + add a dictionary in ./locales.
 * RTL is wired end-to-end (dir attribute, provider) so an RTL language can be
 * added without touching components.
 */
export const SUPPORTED_LANGUAGES = ['ro', 'en'] as const

export type Language = (typeof SUPPORTED_LANGUAGES)[number]

export const DEFAULT_LANGUAGE: Language = 'ro'
export const FALLBACK_LANGUAGE: Language = 'en'

export type Direction = 'ltr' | 'rtl'

/** Languages that render right-to-left. Central list for future RTL locales.
 *  `qpr` is the dev/test-only pseudo-RTL probe (Etapa 5A.2). */
const RTL_LANGUAGES: ReadonlySet<string> = new Set(['ar', 'he', 'fa', 'ur', 'qpr'])

/** BCP-47 locale used for Intl number / date / currency formatting. */
const LOCALE_BY_LANGUAGE: Record<Language, string> = {
  ro: 'ro-RO',
  en: 'en-US',
}

/** Default ISO-4217 currency per language (overridable per call site). */
const CURRENCY_BY_LANGUAGE: Record<Language, string> = {
  ro: 'RON',
  en: 'USD',
}

export function isSupportedLanguage(value: string): value is Language {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
}

export function directionFor(language: string): Direction {
  return RTL_LANGUAGES.has(language) ? 'rtl' : 'ltr'
}

export function localeFor(language: Language): string {
  return LOCALE_BY_LANGUAGE[language]
}

export function defaultCurrencyFor(language: Language): string {
  return CURRENCY_BY_LANGUAGE[language]
}
