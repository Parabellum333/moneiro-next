import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import {
  DEFAULT_LANGUAGE,
  FALLBACK_LANGUAGE,
  SUPPORTED_LANGUAGES,
} from './config'
// Core namespaces are preloaded (always available, no flash): the shell chrome,
// shared UI, errors and accessibility. Feature namespaces load lazily (below).
// The legacy `translation` monolith was fully removed in Etapa 5A.1d.
import commonEn from './locales/en/common'
import commonRo from './locales/ro/common'
import navEn from './locales/en/navigation'
import navRo from './locales/ro/navigation'
import errEn from './locales/en/errors'
import errRo from './locales/ro/errors'
import a11yEn from './locales/en/accessibility'
import a11yRo from './locales/ro/accessibility'
// Etapa 9C — the install/update/offline UX can appear on first load (an
// offline banner must render even before any route-driven lazy chunk would
// otherwise fetch it) or on any route regardless of auth state — a core
// namespace, like common/navigation/errors/accessibility above, not a lazy
// feature namespace.
import pwaEn from './locales/en/pwa'
import pwaRo from './locales/ro/pwa'
import { PSEUDO_LANGUAGES, PSEUDO_LTR, PSEUDO_RTL, pseudoBundle, pseudoEnabled } from './pseudo'

/** Preloaded (bundled) resources: only the small core namespaces. Every feature
 *  namespace (auth/onboarding/settings, the financial set, receipts, reconciliation,
 *  documents, reports, ai, help) arrives through the lazy backend. */
export const resources = {
  en: { common: commonEn, navigation: navEn, errors: errEn, accessibility: a11yEn, pwa: pwaEn },
  ro: { common: commonRo, navigation: navRo, errors: errRo, accessibility: a11yRo, pwa: pwaRo },
} as const

/** Etapa 5A.2 — the pseudo-locales mirror the core namespaces, generated from EN.
 *  Empty in a real production build, so they cannot be selected or loaded there. */
const pseudoCoreResources: Record<string, typeof resources.en> = pseudoEnabled
  ? {
      [PSEUDO_LTR]: pseudoBundle(resources.en, PSEUDO_LTR),
      [PSEUDO_RTL]: pseudoBundle(resources.en, PSEUDO_RTL),
    }
  : {}

/** Language tags i18next will accept. The pseudo-locales are appended only in
 *  development and in the Playwright build. */
export const RUNTIME_LANGUAGES: readonly string[] = [
  ...SUPPORTED_LANGUAGES,
  ...(pseudoEnabled ? PSEUDO_LANGUAGES : []),
]

/** Namespaces preloaded at init; the rest arrive through the lazy backend.
 *  `common` is the default namespace — there is no `translation` anymore. */
export const CORE_NAMESPACES = ['common', 'navigation', 'errors', 'accessibility', 'pwa'] as const
// Feature namespaces load on demand: auth/onboarding/settings (5A.1b), the financial
// set money/planning/debts/savings (5A.1c), and receipts/reconciliation/documents/
// reports/ai/help (5A.1d). `dev` is intentionally absent — it is bundled only into
// the dev-only UI gallery, never shipped to production.
export const LAZY_NAMESPACES = [
  'auth', 'onboarding', 'settings',
  'money', 'planning', 'debts', 'savings',
  'receipts', 'reconciliation', 'documents', 'reports', 'ai', 'help',
  'public',
] as const

// Vite splits each lazy namespace/locale into its own chunk; only the requested
// one is fetched at runtime (Etapa 5A.1b/5A.1c). No extra i18n system, no new library.
import { lazyBackend } from './lazyBackend'

void i18n
  .use(lazyBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { ...resources, ...pseudoCoreResources },
    ns: [...CORE_NAMESPACES],
    // The core namespaces are all "default" so `t('common:x')`, `t('navigation:x')`
    // etc. resolve (and type-check) anywhere without per-component declaration.
    // `common` is first, so a bare unprefixed key resolves against it.
    defaultNS: [...CORE_NAMESPACES],
    fallbackLng: FALLBACK_LANGUAGE,
    supportedLngs: [...RUNTIME_LANGUAGES],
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
