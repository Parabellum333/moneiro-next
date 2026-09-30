import { OCR_LANGUAGES } from '@/features/receipts/ocr/languages'
import { PSEUDO_LTR, PSEUDO_RTL } from './pseudo'

/**
 * Etapa 5A — the single, canonical locale registry for Moneiro. It GENERALIZES
 * the 4B OCR language registry (which stays the source of truth for Tesseract
 * codes) into one typed list that also drives the UI language selector, Intl
 * formatting, direction (RTL) and onboarding suggestions.
 *
 * SEPARATION is deliberate: a locale (UI language) is NOT a country, a fiscal
 * residence, a base currency or a timezone. The `regions`/`currencies` here are
 * only SUGGESTIONS for onboarding — never an automatic override of the user's
 * own choices.
 *
 * In 5A only `ro` and `en` are `enabled` (their dictionaries are complete). The
 * rest are registered — so the foundation is ready — but never appear in the
 * real selector until 5B validates their translations.
 */

export type LocaleDirection = 'ltr' | 'rtl'
export type LocaleScript = 'latin' | 'arabic' | 'hebrew' | 'cjk' | 'greek' | 'devanagari' | 'bengali'

export interface LocaleEntry {
  /** Canonical BCP-47 tag (e.g. 'ro', 'pt-BR', 'zh-CN'). */
  tag: string
  /** Name in its own language. */
  nativeName: string
  /** Name in English (a stable reference; the UI localizes via Intl.DisplayNames). */
  englishName: string
  dir: LocaleDirection
  /** Fallback tag chain resolves to this (ultimately English). */
  fallback: string
  script: LocaleScript
  /** Tesseract traineddata code (from the 4B OCR registry), if OCR is supported. */
  ocr: string | null
  /** BCP-47 locale used for Intl number/date/currency formatting. */
  intlLocale: string
  /** Suggested regions (ISO-3166) — onboarding hint only, never forced. */
  regions: readonly string[]
  /** Suggested currencies (ISO-4217) — onboarding hint only, never forced. */
  currencies: readonly string[]
  /** First day of the week (0 = Sunday … 1 = Monday). Display hint. */
  firstDay: 0 | 1 | 6
  /** True only when the translation is complete + validated (selector-visible). */
  enabled: boolean
}

const ocrCodeFor = (tag: string): string | null => {
  const lower = tag.toLowerCase()
  const hit = OCR_LANGUAGES.find((l) => l.code.toLowerCase() === lower) ?? OCR_LANGUAGES.find((l) => l.code.toLowerCase() === lower.split('-')[0])
  return hit?.tesseract ?? null
}

// Canonical, de-duplicated list. Region variants use correct BCP-47 tags
// (pt-PT/pt-BR, es-ES/es-419, zh-CN/zh-TW); no non-canonical duplicates of a
// base language. Reconciled with the 4B OCR registry (see localeRegistry.test).
const ENTRIES: readonly Omit<LocaleEntry, 'ocr'>[] = [
  { tag: 'ro', nativeName: 'Română', englishName: 'Romanian', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'ro-RO', regions: ['MD', 'RO'], currencies: ['MDL', 'RON'], firstDay: 1, enabled: true },
  { tag: 'en', nativeName: 'English', englishName: 'English', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'en-US', regions: ['US', 'GB'], currencies: ['USD', 'GBP', 'EUR'], firstDay: 0, enabled: true },
  { tag: 'fr', nativeName: 'Français', englishName: 'French', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'fr-FR', regions: ['FR'], currencies: ['EUR'], firstDay: 1, enabled: false },
  { tag: 'de', nativeName: 'Deutsch', englishName: 'German', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'de-DE', regions: ['DE', 'AT'], currencies: ['EUR'], firstDay: 1, enabled: false },
  { tag: 'it', nativeName: 'Italiano', englishName: 'Italian', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'it-IT', regions: ['IT'], currencies: ['EUR'], firstDay: 1, enabled: false },
  { tag: 'es-ES', nativeName: 'Español (España)', englishName: 'Spanish (Spain)', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'es-ES', regions: ['ES'], currencies: ['EUR'], firstDay: 1, enabled: false },
  { tag: 'es-419', nativeName: 'Español (Latinoamérica)', englishName: 'Spanish (Latin America)', dir: 'ltr', fallback: 'es-ES', script: 'latin', intlLocale: 'es-419', regions: ['MX', 'AR', 'CO'], currencies: ['MXN', 'ARS', 'COP'], firstDay: 1, enabled: false },
  { tag: 'pt-PT', nativeName: 'Português (Portugal)', englishName: 'Portuguese (Portugal)', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'pt-PT', regions: ['PT'], currencies: ['EUR'], firstDay: 1, enabled: false },
  { tag: 'pt-BR', nativeName: 'Português (Brasil)', englishName: 'Portuguese (Brazil)', dir: 'ltr', fallback: 'pt-PT', script: 'latin', intlLocale: 'pt-BR', regions: ['BR'], currencies: ['BRL'], firstDay: 0, enabled: false },
  { tag: 'sv', nativeName: 'Svenska', englishName: 'Swedish', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'sv-SE', regions: ['SE'], currencies: ['SEK'], firstDay: 1, enabled: false },
  { tag: 'da', nativeName: 'Dansk', englishName: 'Danish', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'da-DK', regions: ['DK'], currencies: ['DKK'], firstDay: 1, enabled: false },
  { tag: 'nl', nativeName: 'Nederlands', englishName: 'Dutch', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'nl-NL', regions: ['NL', 'BE'], currencies: ['EUR'], firstDay: 1, enabled: false },
  { tag: 'nb', nativeName: 'Norsk (bokmål)', englishName: 'Norwegian Bokmål', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'nb-NO', regions: ['NO'], currencies: ['NOK'], firstDay: 1, enabled: false },
  { tag: 'fi', nativeName: 'Suomi', englishName: 'Finnish', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'fi-FI', regions: ['FI'], currencies: ['EUR'], firstDay: 1, enabled: false },
  { tag: 'tr', nativeName: 'Türkçe', englishName: 'Turkish', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'tr-TR', regions: ['TR'], currencies: ['TRY'], firstDay: 1, enabled: false },
  { tag: 'pl', nativeName: 'Polski', englishName: 'Polish', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'pl-PL', regions: ['PL'], currencies: ['PLN'], firstDay: 1, enabled: false },
  { tag: 'cs', nativeName: 'Čeština', englishName: 'Czech', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'cs-CZ', regions: ['CZ'], currencies: ['CZK'], firstDay: 1, enabled: false },
  { tag: 'id', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'id-ID', regions: ['ID'], currencies: ['IDR'], firstDay: 1, enabled: false },
  { tag: 'el', nativeName: 'Ελληνικά', englishName: 'Greek', dir: 'ltr', fallback: 'en', script: 'greek', intlLocale: 'el-GR', regions: ['GR'], currencies: ['EUR'], firstDay: 1, enabled: false },
  { tag: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', dir: 'ltr', fallback: 'en', script: 'devanagari', intlLocale: 'hi-IN', regions: ['IN'], currencies: ['INR'], firstDay: 0, enabled: false },
  { tag: 'bn', nativeName: 'বাংলা', englishName: 'Bengali', dir: 'ltr', fallback: 'en', script: 'bengali', intlLocale: 'bn-IN', regions: ['IN', 'BD'], currencies: ['INR', 'BDT'], firstDay: 0, enabled: false },
  { tag: 'ja', nativeName: '日本語', englishName: 'Japanese', dir: 'ltr', fallback: 'en', script: 'cjk', intlLocale: 'ja-JP', regions: ['JP'], currencies: ['JPY'], firstDay: 0, enabled: false },
  { tag: 'ko', nativeName: '한국어', englishName: 'Korean', dir: 'ltr', fallback: 'en', script: 'cjk', intlLocale: 'ko-KR', regions: ['KR'], currencies: ['KRW'], firstDay: 0, enabled: false },
  { tag: 'zh-CN', nativeName: '简体中文', englishName: 'Chinese (Simplified)', dir: 'ltr', fallback: 'en', script: 'cjk', intlLocale: 'zh-CN', regions: ['CN'], currencies: ['CNY'], firstDay: 1, enabled: false },
  { tag: 'zh-TW', nativeName: '繁體中文', englishName: 'Chinese (Traditional)', dir: 'ltr', fallback: 'zh-CN', script: 'cjk', intlLocale: 'zh-TW', regions: ['TW'], currencies: ['TWD'], firstDay: 0, enabled: false },
  { tag: 'ar', nativeName: 'العربية', englishName: 'Arabic', dir: 'rtl', fallback: 'en', script: 'arabic', intlLocale: 'ar', regions: ['SA', 'AE'], currencies: ['SAR', 'AED'], firstDay: 6, enabled: false },
  { tag: 'he', nativeName: 'עברית', englishName: 'Hebrew', dir: 'rtl', fallback: 'en', script: 'hebrew', intlLocale: 'he-IL', regions: ['IL'], currencies: ['ILS'], firstDay: 0, enabled: false },
  // Etapa 5A.2 — dev/test-only pseudo-locales (private-use qaa–qtz subtags).
  // Generated from EN at runtime; `enabled: false` keeps them out of the real
  // selector for good, and their Intl locale stays en-US so amounts, dates and
  // separators remain deterministic while direction/expansion are exercised.
  { tag: PSEUDO_LTR, nativeName: 'Pseudo (extended)', englishName: 'Pseudo (extended, LTR)', dir: 'ltr', fallback: 'en', script: 'latin', intlLocale: 'en-US', regions: [], currencies: [], firstDay: 1, enabled: false },
  { tag: PSEUDO_RTL, nativeName: 'Pseudo (RTL)', englishName: 'Pseudo (right-to-left)', dir: 'rtl', fallback: 'en', script: 'latin', intlLocale: 'en-US', regions: [], currencies: [], firstDay: 6, enabled: false },
]

export const LOCALES: readonly LocaleEntry[] = ENTRIES.map((e) => ({ ...e, ocr: ocrCodeFor(e.tag) }))

const BY_TAG = new Map(LOCALES.map((l) => [l.tag.toLowerCase(), l]))

/** Resolves a BCP-47 tag (case-insensitive) to a registry entry, falling back
 *  from a region variant to its base (e.g. 'de-CH' → 'de'), then null. */
export function resolveLocale(tag: string | null | undefined): LocaleEntry | null {
  if (!tag) return null
  const lower = tag.toLowerCase()
  const direct = BY_TAG.get(lower)
  if (direct) return direct
  const base = lower.split('-')[0]!
  if (base !== lower) {
    const baseEntry = BY_TAG.get(base) ?? LOCALES.find((l) => l.tag.toLowerCase().startsWith(`${base}-`))
    if (baseEntry) return baseEntry
  }
  return null
}

/** Locales whose translation is complete — the ONLY ones shown in the selector. */
export function enabledLocales(): readonly LocaleEntry[] {
  return LOCALES.filter((l) => l.enabled)
}

/** Direction for a tag (RTL for Arabic/Hebrew families), defaulting to ltr. */
export function directionForTag(tag: string): LocaleDirection {
  return resolveLocale(tag)?.dir ?? 'ltr'
}

/** The Intl BCP-47 locale for formatting (falls back to the tag itself, then en-US). */
export function intlLocaleFor(tag: string): string {
  return resolveLocale(tag)?.intlLocale ?? tag ?? 'en-US'
}
