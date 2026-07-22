import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Wallet, ScanLine, Inbox, TrendingUp, Target, Sigma } from 'lucide-react'
import { Button, Card, EmptyState } from '@/components/ui'

/**
 * "Today" home. For a brand-new user this shows only the real, honest state:
 * no accounts, no transactions — no invented balances, scores or charts.
 */
export function TodayPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const capabilities = [
    { icon: Sigma, text: t('today.capabilityBalance') },
    { icon: TrendingUp, text: t('today.capabilityCashflow') },
    { icon: Target, text: t('today.capabilityPlans') },
    { icon: Wallet, text: t('today.capabilityInsights') },
  ]

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-ink">{t('today.greeting')}</h1>
        <p className="text-base text-ink-muted">{t('today.subtitle')}</p>
      </header>

      <EmptyState
        icon={Inbox}
        title={t('today.emptyTitle')}
        description={t('today.emptyBody')}
        actions={
          <>
            <Button
              size="lg"
              leadingIcon={<Wallet className="h-5 w-5" aria-hidden="true" />}
              onClick={() => navigate('/app/money')}
            >
              {t('today.addAccount')}
            </Button>
            <Button
              size="lg"
              variant="secondary"
              leadingIcon={<ScanLine className="h-5 w-5" aria-hidden="true" />}
              onClick={() => navigate('/app/documents')}
            >
              {t('today.scanReceipt')}
            </Button>
          </>
        }
      />

      <Card>
        <h2 className="text-base font-semibold text-ink">{t('today.whatTitle')}</h2>
        <p className="mt-1 text-sm text-ink-muted">{t('today.whatBody')}</p>
        <ul className="mt-4 flex flex-col gap-3">
          {capabilities.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-positive-soft text-positive">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-base text-ink">{text}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
