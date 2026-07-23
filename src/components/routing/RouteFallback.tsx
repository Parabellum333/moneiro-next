import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'

/**
 * Accessible fallback shown while a lazily-loaded route chunk is fetched.
 * Announces itself to assistive tech via role="status" + aria-live.
 */
export function RouteFallback() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-live="polite" className="flex min-h-[40vh] items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-ink-subtle" aria-hidden="true" />
      <span className="sr-only">{t('common.loading')}</span>
    </div>
  )
}
