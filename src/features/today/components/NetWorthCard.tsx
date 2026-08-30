import { useTranslation } from 'react-i18next'
import { Landmark } from 'lucide-react'
import { Card, EmptyState, ErrorState, LinkButton, Skeleton } from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import type { CurrencyTotals } from '../todayModel'
import { TodaySection } from './TodaySection'

/**
 * Premium 1.0 Gate 8a — balances, strictly per currency.
 *
 * Two different, explicitly-labelled totals per currency:
 *  - **Net worth** — the signed balances of accounts flagged
 *    `include_in_net_worth` (a liability's balance is negative, so it
 *    subtracts — this is the same grouping `TodayPage` has always used).
 *  - **Available to spend** — the balances of non-liability accounts flagged
 *    `available_for_spending`. This is the same account set Safe-to-Spend
 *    starts from, shown here per currency rather than only in base currency.
 *
 * The two are never added together, and no currency is ever converted into
 * another: with no authorised FX conversion for balances, a single
 * cross-currency "total" would be a fabricated number. When more than one
 * currency is present the page says so in words.
 */
export function NetWorthCard({
  totals,
  language,
  isLoading,
  isError,
  onRetry,
}: {
  totals: CurrencyTotals[]
  language: string
  isLoading: boolean
  isError: boolean
  onRetry?: () => void
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  return (
    <TodaySection
      id="today-balances"
      title={t('money:today.balancesTitle')}
      action={
        <LinkButton to="/app/money" variant="ghost">
          {t('money:today.viewAccounts')}
        </LinkButton>
      }
    >
      {isError ? (
        <div data-today-state="error" data-today-section="balances">
          <ErrorState
            tone="warning"
            title={t('money:today.sectionErrorTitle')}
            onRetry={onRetry}
            retryLabel={t('common:retry')}
          >
            {t('money:today.sectionErrorBody')}
          </ErrorState>
        </div>
      ) : isLoading ? (
        <div data-today-state="loading" data-today-section="balances">
          <Skeleton className="h-40 w-full" />
        </div>
      ) : totals.length === 0 ? (
        <div data-today-state="empty" data-today-section="balances">
          <EmptyState
            icon={Landmark}
            title={t('money:today.balancesEmptyTitle')}
            description={t('money:today.balancesEmptyBody')}
          />
        </div>
      ) : (
        <Card className="flex flex-col gap-4">
          <ul className="flex flex-col gap-4">
            {totals.map((row) => (
              <li key={row.currency} className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                  {row.currency}
                </span>
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-sm text-ink-muted">
                    {t('money:today.balancesNetLabel')}
                  </span>
                  <span className="text-2xl font-semibold tracking-tight text-ink">
                    {formatMoney(row.netWorth, row.currency, language)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-sm text-ink-muted">
                    {t('money:today.balancesAvailableLabel')}
                  </span>
                  <span className="text-base font-medium text-ink">
                    {formatMoney(row.available, row.currency, language)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-sm text-ink-subtle">{t('money:today.balancesNote')}</p>
          {totals.length > 1 && (
            <p className="text-sm text-ink-subtle" data-testid="today-multi-currency-note">
              {t('money:today.balancesPerCurrencyNote')}
            </p>
          )}
        </Card>
      )}
    </TodaySection>
  )
}
