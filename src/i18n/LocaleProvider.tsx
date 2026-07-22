import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { directionFor } from './config'

/**
 * Keeps the document's `lang` and `dir` attributes in sync with the active
 * language. Single place that owns direction, so RTL support is centralized.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation()
  const language = i18n.language

  useEffect(() => {
    const root = document.documentElement
    root.lang = language
    root.dir = directionFor(language)
  }, [language])

  return children
}
