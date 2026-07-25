import 'i18next'
import type { Dictionary } from './locales/ro'
import commonEn from './locales/en/common'
import navigationEn from './locales/en/navigation'
import authEn from './locales/en/auth'
import onboardingEn from './locales/en/onboarding'
import settingsEn from './locales/en/settings'
import errorsEn from './locales/en/errors'
import accessibilityEn from './locales/en/accessibility'

/**
 * Full key type-safety for `t()`. `translation` is the legacy (deferred) module
 * set; the seven migrated namespaces are typed from the canonical EN files, so a
 * wrong `ns:key` is a compile error (Etapa 5A.1b).
 */
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: ['translation', 'common', 'navigation', 'errors', 'accessibility']
    resources: {
      translation: Dictionary
      common: typeof commonEn
      navigation: typeof navigationEn
      auth: typeof authEn
      onboarding: typeof onboardingEn
      settings: typeof settingsEn
      errors: typeof errorsEn
      accessibility: typeof accessibilityEn
    }
  }
}
