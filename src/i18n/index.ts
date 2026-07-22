import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import {
  DEFAULT_LANGUAGE,
  FALLBACK_LANGUAGE,
  SUPPORTED_LANGUAGES,
} from './config'
import { ro } from './locales/ro'
import { en } from './locales/en'

export const resources = {
  ro: { translation: ro },
  en: { translation: en },
} as const

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: FALLBACK_LANGUAGE,
    supportedLngs: [...SUPPORTED_LANGUAGES],
    load: 'languageOnly',
    nonExplicitSupportedLngs: true,
    interpolation: {
      // React already escapes output.
      escapeValue: false,
    },
    detection: {
      order: ['localStorage', 'navigator', 'htmlTag'],
      lookupLocalStorage: 'moneiro.language',
      caches: ['localStorage'],
    },
    returnNull: false,
  })

// Ensure a concrete default even if detection yields an unsupported language.
if (!i18n.language) {
  void i18n.changeLanguage(DEFAULT_LANGUAGE)
}

export default i18n
