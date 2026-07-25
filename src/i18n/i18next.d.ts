import 'i18next'
import type { Dictionary } from './locales/ro'
import commonEn from './locales/en/common'
import navigationEn from './locales/en/navigation'
import authEn from './locales/en/auth'
import onboardingEn from './locales/en/onboarding'
import settingsEn from './locales/en/settings'
import errorsEn from './locales/en/errors'
import accessibilityEn from './locales/en/accessibility'
import moneyEn from './locales/en/money'
import planningEn from './locales/en/planning'
import debtsEn from './locales/en/debts'
import savingsEn from './locales/en/savings'

/**
 * Full key type-safety for `t()`. `translation` is the legacy (deferred) module
 * set; the migrated namespaces are typed from the canonical EN files, so a wrong
 * `ns:key` is a compile error (Etapa 5A.1b core, 5A.1c financial). The financial
 * namespaces stay OUT of `defaultNS`: a component using `money:`/`planning:`/
 * `debts:`/`savings:` must declare it in `useTranslation`, which is exactly what
 * triggers the lazy load — so tsc guarantees every user of a namespace loads it.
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
      money: typeof moneyEn
      planning: typeof planningEn
      debts: typeof debtsEn
      savings: typeof savingsEn
    }
  }
}
