import { useTranslation } from 'react-i18next'
import { Card, ErrorState, Skeleton } from '@/components/ui'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useDebts, useBudgetPeriods, useRecurringRules } from '../usePlanning'
import { SafeToSpendCard } from './SafeToSpendCard'

export function OverviewTab() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'planning'])
  const rules = useRecurringRules()
  const periods = useBudgetPeriods()
  const debts = useDebts()
  // Premium 1.0 Gate 1d — the same household month BudgetTab defaults to.
  const currentMonthFirst = `${useProfileToday().slice(0, 7)}-01`

  const activeRules = (rules.data ?? []).filter((r) => r.status === 'active').length
  const budgetActive = (periods.data ?? []).some((p) => p.month === currentMonthFirst && p.status === 'active')
  const activeDebts = (debts.data ?? []).filter((d) => !d.is_archived).length
  const statsLoading = rules.isLoading || periods.isLoading || debts.isLoading
  const statsError = rules.isError || periods.isError || debts.isError

  const stats: { label: string; value: string }[] = [
    { label: t('planning:overview.recurring'), value: String(activeRules) },
    { label: t('planning:overview.budget'), value: budgetActive ? t('planning:overview.budgetActive') : t('planning:overview.budgetNone') },
    { label: t('planning:overview.debts'), value: String(activeDebts) },
  ]

  return (
    <div className="flex flex-col gap-6">
      <SafeToSpendCard />
      {statsError ? (
        <ErrorState
          title={t('common:errorTitle')}
          onRetry={() => {
            void Promise.all([rules.refetch(), periods.refetch(), debts.refetch()])
          }}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      ) : statsLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" data-plans-state="loading">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {stats.map((s) => (
            <Card key={s.label} elevation="plain" className="flex flex-col gap-1 p-4">
              <span className="text-sm text-ink-muted">{s.label}</span>
              <span className="text-xl font-semibold text-ink">{s.value}</span>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
