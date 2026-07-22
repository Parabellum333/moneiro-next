import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/** Neutral full-screen loading state shown while the session is restored. */
export function FullScreenLoader() {
  const { t } = useTranslation()
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-canvas"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
      <span className="sr-only">{t('common.loading')}</span>
    </div>
  )
}
