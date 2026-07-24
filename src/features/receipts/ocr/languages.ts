/**
 * Central registry of OCR languages (Etapa 4B). This is the single source of
 * truth mapping UI/BCP-47 language codes to Tesseract traineddata codes, RTL
 * direction and script family — NOT the app-wide UI translation set. Only the
 * needed traineddata pack is ever loaded; the whole set is never fetched at once.
 */

export type OcrScript = 'latin' | 'arabic' | 'hebrew' | 'cjk' | 'other'

export interface OcrLanguage {
  /** Stable key used in the UI/result (a BCP-47-ish code). */
  code: string
  /** Tesseract traineddata code (e.g. 'ron', 'chi_sim'). */
  tesseract: string
  /** Display name (kept here; UI may localize separately). */
  label: string
  /** Right-to-left script. */
  rtl: boolean
  script: OcrScript
}

/**
 * The registry. Several BCP-47 variants collapse onto one traineddata code
 * (e.g. pt-PT and pt-BR → por). Order is display order.
 */
export const OCR_LANGUAGES: readonly OcrLanguage[] = [
  { code: 'ro', tesseract: 'ron', label: 'Română', rtl: false, script: 'latin' },
  { code: 'en', tesseract: 'eng', label: 'English', rtl: false, script: 'latin' },
  { code: 'fr', tesseract: 'fra', label: 'Français', rtl: false, script: 'latin' },
  { code: 'de', tesseract: 'deu', label: 'Deutsch', rtl: false, script: 'latin' },
  { code: 'it', tesseract: 'ita', label: 'Italiano', rtl: false, script: 'latin' },
  { code: 'es-ES', tesseract: 'spa', label: 'Español (ES)', rtl: false, script: 'latin' },
  { code: 'es-419', tesseract: 'spa', label: 'Español (LatAm)', rtl: false, script: 'latin' },
  { code: 'pt-PT', tesseract: 'por', label: 'Português (PT)', rtl: false, script: 'latin' },
  { code: 'pt-BR', tesseract: 'por', label: 'Português (BR)', rtl: false, script: 'latin' },
  { code: 'sv', tesseract: 'swe', label: 'Svenska', rtl: false, script: 'latin' },
  { code: 'nb', tesseract: 'nor', label: 'Norsk (bokmål)', rtl: false, script: 'latin' },
  { code: 'no', tesseract: 'nor', label: 'Norsk', rtl: false, script: 'latin' },
  { code: 'fi', tesseract: 'fin', label: 'Suomi', rtl: false, script: 'latin' },
  { code: 'tr', tesseract: 'tur', label: 'Türkçe', rtl: false, script: 'latin' },
  { code: 'pl', tesseract: 'pol', label: 'Polski', rtl: false, script: 'latin' },
  { code: 'cs', tesseract: 'ces', label: 'Čeština', rtl: false, script: 'latin' },
  { code: 'id', tesseract: 'ind', label: 'Bahasa Indonesia', rtl: false, script: 'latin' },
  { code: 'el', tesseract: 'ell', label: 'Ελληνικά', rtl: false, script: 'other' },
  { code: 'ar', tesseract: 'ara', label: 'العربية', rtl: true, script: 'arabic' },
  { code: 'he', tesseract: 'heb', label: 'עברית', rtl: true, script: 'hebrew' },
  { code: 'hi', tesseract: 'hin', label: 'हिन्दी', rtl: false, script: 'other' },
  { code: 'ja', tesseract: 'jpn', label: '日本語', rtl: false, script: 'cjk' },
  { code: 'zh-CN', tesseract: 'chi_sim', label: '简体中文', rtl: false, script: 'cjk' },
  { code: 'zh-TW', tesseract: 'chi_tra', label: '繁體中文', rtl: false, script: 'cjk' },
]

const BY_CODE = new Map(OCR_LANGUAGES.map((l) => [l.code.toLowerCase(), l]))

/** English is combined with a Latin language when receipts mix in English
 *  tokens — but only for Latin scripts, and never as a duplicate of English. */
export const LATIN_SECONDARY = 'eng'

/**
 * Resolves a UI/BCP-47 code (case-insensitive) to a registry entry. Falls back
 * from a region variant to its base (e.g. 'es-MX' → 'es-ES' → 'es'), then null.
 */
export function resolveOcrLanguage(code: string | null | undefined): OcrLanguage | null {
  if (!code) return null
  const lower = code.toLowerCase()
  const direct = BY_CODE.get(lower)
  if (direct) return direct
  const base = lower.split('-')[0]!
  if (base !== lower) {
    // Prefer an exact base entry, else the first variant sharing that base.
    const baseEntry = BY_CODE.get(base) ?? OCR_LANGUAGES.find((l) => l.code.toLowerCase().startsWith(`${base}-`))
    if (baseEntry) return baseEntry
  }
  return null
}

/** The Tesseract language list for a run: the primary, optionally + English for
 *  Latin scripts (deduplicated — English never pairs with itself). */
export function tesseractLangsFor(language: OcrLanguage, combineEnglish: boolean): string[] {
  const primary = language.tesseract
  if (!combineEnglish || language.script !== 'latin' || primary === LATIN_SECONDARY) return [primary]
  return [primary, LATIN_SECONDARY]
}

/** The default suggested OCR language from a profile locale / UI language. */
export function suggestOcrLanguage(profileLocale: string | null | undefined, uiLanguage: string): OcrLanguage {
  return resolveOcrLanguage(profileLocale) ?? resolveOcrLanguage(uiLanguage) ?? BY_CODE.get('en')!
}

// Languages that conventionally write the decimal separator as a comma.
const COMMA_DECIMAL = new Set([
  'ro', 'fr', 'de', 'it', 'es-es', 'es-419', 'pt-pt', 'pt-br', 'sv', 'nb', 'no', 'fi', 'tr', 'pl', 'cs', 'el', 'id', 'ar',
])

/** The decimal-separator hint for a language (a tie-breaker for money parsing). */
export function decimalHintFor(language: OcrLanguage): '.' | ',' {
  return COMMA_DECIMAL.has(language.code.toLowerCase()) ? ',' : '.'
}
