import { useTranslation } from 'react-i18next'
import { Card, ErrorState, LinkButton, Skeleton } from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import type { WatchedCategoryRow } from '../useWatchedCategories'
import { TodaySection } from './TodaySection'

export interface WatchedCategoriesCardProps {
  watchedIds: string[]
  rows: WatchedCategoryRow[]
  labelFor: (categoryId: string) => string
  language: string
  isLoading: boolean
  isError: boolean
  onRetry?: () => void
}

/**
 * Track C, CI-A5 — the categories the user starred in Reports, with this
 * month's spending so far compared with last month through the same day and,
 * when budgeted, the plan. Every figure is in its own currency.
 */
export function WatchedCategoriesCard({
  watchedIds,
  rows,
  labelFor,
  language,
  isLoading,
  isError,
  onRetry,
}: WatchedCategoriesCardProps) {
  const { t } = useTranslation(['common', 'money'])
  const money = (amount: string, currency: string) => formatMoney(amount, currency, language)
  const withSpending = new Set(rows.map((r) => r.categoryId))
  const idle = watchedIds.filter((id) => !withSpending.has(id))

  return (
    <TodaySection
      id="today-watched"
      title={t('money:today.watchedTitle')}
      action={
        <LinkButton to="/app/reports" variant="ghost">
          {t('money:today.watchedManage')}
        </LinkButton>
      }
    >
      {isError ? (
        <div data-today-state="error" data-today-section="watched">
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
        <div data-today-state="loading" data-today-section="watched">
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (
        <Card data-today-section="watched">
          <ul className="flex flex-col divide-y divide-border">
            {rows.map((row) => (
              <li
                key={`${row.categoryId}-${row.currency}`}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-base text-ink">{labelFor(row.categoryId)}</span>
                  <span className="text-sm text-ink-muted">
                    {row.delta === '0.0000'
                      ? t('money:today.watchedSame')
                      : row.delta.startsWith('-')
                        ? t('money:today.watchedLess', { amount: money(row.delta.slice(1), row.currency) })
                        : t('money:today.watchedMore', { amount: money(row.delta, row.currency) })}
                  </span>
                  {row.planned !== null && (
                    <span className="text-sm text-ink-muted">
                      {t('money:today.watchedBudget', { amount: money(row.planned, row.currency) })}
                    </span>
                  )}
                </div>
                <span className="shrink-0 text-base font-semibold text-ink">
                  {money(row.spent, row.currency)}
                </span>
              </li>
            ))}
            {idle.map((id) => (
              <li
                key={id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0"
              >
                <span className="truncate text-base text-ink">{labelFor(id)}</span>
                <span className="text-sm text-ink-muted">{t('money:today.watchedNothing')}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </TodaySection>
  )
}
