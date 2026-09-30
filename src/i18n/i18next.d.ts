import 'i18next'
import commonEn from './locales/en/common'
import navigationEn from './locales/en/navigation'
import authEn from './locales/en/auth'
import onboardingEn from './locales/en/onboarding'
import settingsEn from './locales/en/settings'
import errorsEn from './locales/en/errors'
import accessibilityEn from './locales/en/accessibility'
import pwaEn from './locales/en/pwa'
import moneyEn from './locales/en/money'
import planningEn from './locales/en/planning'
import debtsEn from './locales/en/debts'
import savingsEn from './locales/en/savings'
import receiptsEn from './locales/en/receipts'
import reconciliationEn from './locales/en/reconciliation'
import documentsEn from './locales/en/documents'
import reportsEn from './locales/en/reports'
import aiEn from './locales/en/ai'
import taxEn from './locales/en/tax'
import helpEn from './locales/en/help'
import devEn from './locales/en/dev'
import publicEn from './locales/en/public'

/**
 * Full key type-safety for `t()`. There is no `translation` namespace anymore
 * (removed in Etapa 5A.1d); `common` is the default. Every namespace is typed from
 * its canonical EN file, so a wrong `ns:key` is a compile error. The non-core
 * namespaces stay OUT of `defaultNS`: a component using e.g. `money:`/`receipts:`
 * must declare it in `useTranslation`, which is exactly what triggers its lazy load
 * — so tsc guarantees every user of a namespace also loads it. `dev` is types-only
 * here (a .d.ts emits no JS); it is registered at runtime by the dev UI gallery.
 */
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: ['common', 'navigation', 'errors', 'accessibility', 'pwa']
    resources: {
      common: typeof commonEn
      navigation: typeof navigationEn
      auth: typeof authEn
      onboarding: typeof onboardingEn
      settings: typeof settingsEn
      errors: typeof errorsEn
      accessibility: typeof accessibilityEn
      pwa: typeof pwaEn
      money: typeof moneyEn
      planning: typeof planningEn
      debts: typeof debtsEn
      savings: typeof savingsEn
      receipts: typeof receiptsEn
      reconciliation: typeof reconciliationEn
      documents: typeof documentsEn
      reports: typeof reportsEn
      ai: typeof aiEn
      tax: typeof taxEn
      help: typeof helpEn
      dev: typeof devEn
      public: typeof publicEn
    }
  }
}
