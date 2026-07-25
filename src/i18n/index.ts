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
// Core namespaces are preloaded (always available, no flash): the shell chrome,
// shared UI, errors and accessibility. Feature namespaces load lazily (below).
import commonEn from './locales/en/common'
import commonRo from './locales/ro/common'
import navEn from './locales/en/navigation'
import navRo from './locales/ro/navigation'
import errEn from './locales/en/errors'
import errRo from './locales/ro/errors'
import a11yEn from './locales/en/accessibility'
import a11yRo from './locales/ro/accessibility'

/** Preloaded (bundled) resources: legacy `translation` (deferred modules) + the
 *  small core namespaces. auth/onboarding/settings are NOT here — they lazy-load. */
export const resources = {
  en: { translation: en, common: commonEn, navigation: navEn, errors: errEn, accessibility: a11yEn },
  ro: { translation: ro, common: commonRo, navigation: navRo, errors: errRo, accessibility: a11yRo },
} as const

/** Namespaces preloaded at init; the rest arrive through the lazy backend. */
export const CORE_NAMESPACES = ['translation', 'common', 'navigation', 'errors', 'accessibility'] as const
export const LAZY_NAMESPACES = ['auth', 'onboarding', 'settings'] as const

// Vite splits each lazy namespace/locale into its own chunk; only the requested
// one is fetched at runtime (Etapa 5A.1b). No extra i18n system, no new library.
const lazyModules = import.meta.glob('./locales/*/{auth,onboarding,settings}.ts', { import: 'default' })
const lazyBackend = {
  type: 'backend' as const,
  init() {},
  read(lng: string, ns: string, callback: (err: unknown, data: unknown) => void) {
    const loader = lazyModules[`./locales/${lng}/${ns}.ts`]
    if (!loader) {
      callback(new Error(`no lazy namespace ${lng}/${ns}`), null)
      return
    }
    void loader().then((mod) => callback(null, mod)).catch((e) => callback(e, null))
  },
}

void i18n
  .use(lazyBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    ns: [...CORE_NAMESPACES],
    // The core namespaces are all "default" so `t('common:x')`, `t('navigation:x')`
    // etc. resolve (and type-check) anywhere without per-component declaration.
    // Bare keys still resolve against 'translation' (first) — the deferred modules.
    defaultNS: [...CORE_NAMESPACES],
    fallbackLng: FALLBACK_LANGUAGE,
    supportedLngs: [...SUPPORTED_LANGUAGES],
    load: 'languageOnly',
    nonExplicitSupportedLngs: true,
    // Some resources are bundled (above), the rest come from the lazy backend.
    partialBundledLanguages: true,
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
