import 'i18next'
import type { Dictionary } from './locales/ro'

/** Gives `t()` full key autocompletion and type-safety from the RO dictionary. */
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation'
    resources: {
      translation: Dictionary
    }
  }
}
