import { useTranslation } from 'react-i18next'
import { CalendarClock } from 'lucide-react'
import { Badge, Card, EmptyState, ErrorState, LinkButton, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import { categoryLabel } from '@/features/finance/model'
import type { CategoryView } from '@/features/finance/model'
import type { ObligationsSlice } from '../todayModel'
import { TodaySection } from './TodaySection'

/**
 * Premium 1.0 Gate 8a — the obligations already inside the Safe-to-Spend
 * horizon, listed rather than only subtracted.
 *
 * Source: the exact same open expense occurrences `useSafeToSpend()` feeds
 * into the engine — no second query, no second horizon, no second definition
 * of "today". "Overdue" is the domain's own `effectiveOccurrenceStatus`
 * (an open, planned occurrence past its due date), never inferred here.
 *
 * Each row keeps the amount in the currency of the rule that produced it and
 * is never converted or added to a row in another currency.
 */
export function ObligationsCard({
  obligations,
  categories,
  horizonEnd,
  language,
  isLoading,
  isError,
  onRetry,
}: {
  obligations: ObligationsSlice
  categories: CategoryView[]
  horizonEnd: string
  language: string
  isLoading: boolean
  isError: boolean
  onRetry?: () => void
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  const nameFor = (categoryId: string | null): string => {
    if (!categoryId) return ''
    const category = categories.find((c) => c.id === categoryId)
    return category ? categoryLabel(category, (k) => tk(t, k)) : ''
  }

  return (
    <TodaySection
      id="today-obligations"
      title={t('money:today.obligationsTitle')}
      action={
        <LinkButton to="/app/plans?tab=recurring" variant="ghost">
          {t('money:today.viewRecurring')}
        </LinkButton>
      }
    >
      {isError ? (
        <div data-today-state="error" data-today-section="obligations">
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
        <div data-today-state="loading" data-today-section="obligations">
          <Skeleton className="h-40 w-full" />
        </div>
      ) : obligations.items.length === 0 ? (
        <div data-today-state="empty" data-today-section="obligations">
          <EmptyState
            icon={CalendarClock}
            title={t('money:today.obligationsEmptyTitle')}
            description={t('money:today.obligationsEmptyBody')}
          />
        </div>
      ) : (
        <Card className="flex flex-col gap-4">
          <p className="text-sm text-ink-subtle">
            {t('money:today.obligationsNote', { date: formatIsoDate(horizonEnd, language) })}
          </p>
          <ul className="flex flex-col divide-y divide-border">
            {obligations.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-base text-ink">
                    {item.merchant ||
                      nameFor(item.categoryId) ||
                      formatIsoDate(item.dueDate, language)}
                  </span>
                  <span className="flex items-center gap-2 text-sm text-ink-muted">
                    {formatIsoDate(item.dueDate, language)}
                    {/* Never colour-only: the overdue state is a word, and the
                        badge tone is redundant reinforcement of that word. */}
                    {item.isOverdue && (
                      <Badge tone="danger">{t('money:today.obligationsOverdue')}</Badge>
                    )}
                  </span>
                </div>
                <span className="shrink-0 text-base font-semibold text-ink">
                  {formatMoney(item.amount, item.currency, language)}
                </span>
              </li>
            ))}
          </ul>
          {obligations.truncated && (
            <p className="text-sm text-ink-subtle">
              {t('money:today.obligationsTruncated', {
                shown: obligations.items.length,
                total: obligations.total,
              })}
            </p>
          )}
        </Card>
      )}
    </TodaySection>
  )
}
