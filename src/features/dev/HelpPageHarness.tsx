import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { HelpPage } from '@/features/help/HelpPage'

/**
 * Dev/e2e-only harness (Etapa 5A.1d) — not shipped in real production builds
 * (routed only under import.meta.env.DEV or VITE_E2E). Renders the real page shell
 * without auth/data to prove the lazy `help` namespace loads and renders real
 * RO/EN copy with no raw `ns:key` leak and no horizontal overflow at every breakpoint.
 */
export function HelpPageHarness() {
  const { i18n } = useTranslation('help')
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  useEffect(() => {
    const language = params.get('lang')
    if (
      language === 'ro' ||
      language === 'en' ||
      language === 'qps' ||
      language === 'qpr'
    ) {
      void i18n.changeLanguage(language)
    }
  }, [i18n, params])

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <HelpPage />
    </div>
  )
}
