import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { Card } from '@/components/ui'
import { FxConverter } from '../components/FxConverter'

/**
 * The in-app currency converter, reached from Money. It uses the live edge
 * function provider (authenticated) to fetch an auditable reference rate.
 */
export function FxConverterPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'reconciliation'])
  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/app/money"
        className="inline-flex min-h-touch items-center gap-2 self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <ArrowLeft className="h-4 w-4 rtl-flip" aria-hidden="true" />
        {t('reconciliation:actions.back')}
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{t('money:fx.title')}</h1>
        <p className="text-sm text-ink-muted">{t('money:fx.subtitle')}</p>
      </header>
      <Card elevation="plain" className="p-4">
        <FxConverter />
      </Card>
    </div>
  )
}
