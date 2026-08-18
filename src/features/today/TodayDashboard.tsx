import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/ui'
import { formatIsoDate } from '@/i18n/format'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'
import { SafeToSpendView } from '@/features/planning/components/SafeToSpendCard'
import type { SafeToSpend } from '@/features/planning/useSafeToSpend'
import { NetWorthCard } from './components/NetWorthCard'
import { ObligationsCard } from './components/ObligationsCard'
import { RecentTransactionsCard } from './components/RecentTransactionsCard'
import { ShortcutsCard } from './components/ShortcutsCard'
import { TodayAlertList } from './components/TodayAlertList'
import { deriveTodayAlerts } from './todayAlerts'
import { currencyTotalsFor, obligationsFrom, RECENT_TRANSACTIONS_LIMIT } from './todayModel'

export interface TodayQuery<T> {
  isLoading: boolean
  isError: boolean
  data: T
}

export interface TodayDashboardProps {
  /** From `profiles.display_name`; the greeting is neutral when absent. */
  displayName: string | null
  /** The household calendar day (`YYYY-MM-DD`), from `useProfileToday()`. */
  today: string
  /** UI language, for `Intl` money/date formatting. */
  language: string
  /** Exactly what `useSafeToSpend()` returned — never a re-derived copy. */
  safeToSpend: SafeToSpend
  accounts: TodayQuery<AccountView[]>
  transactions: TodayQuery<TransactionView[]>
  categories: CategoryView[]
  /** `true` when the Documents/receipts feature flag is on. */
  showDocuments: boolean
  /**
   * The goals card. Passed in rather than mounted here so the page container
   * and the dev harness can each supply the same real component with their
   * own data source (live hooks vs. static fixture) — there is no second
   * implementation of the goals card anywhere.
   */
  goals: ReactNode
}

/**
 * Premium 1.0 Gate 8a — the Today dashboard, as a pure, prop-driven view.
 *
 * Reading order (DOM order, which is also the visual order at every
 * breakpoint — this page uses no CSS `order` anywhere):
 *
 *  1. page header (`h1`) + the household's civil date
 *  2. Safe-to-Spend — the dominant figure
 *  3. local alerts
 *  4. balances per currency | shortcuts
 *  5. upcoming obligations | goals
 *  6. recent transactions
 *
 * The alerts sit at (3) rather than last: every one of them explains why the
 * figure directly above it looks the way it does, and a danger-level alert
 * pushed below four other sections would be below the fold on a phone. This
 * is the one place Today's layout departs from the order the gate brief
 * enumerates; it is recorded in `docs/today-dashboard.md`.
 *
 * Each section owns its own loading / empty / error rendering, so one failed
 * query degrades exactly one section and the rest of the dashboard stays
 * usable.
 */
export function TodayDashboard({
  displayName,
  today,
  language,
  safeToSpend,
  accounts,
  transactions,
  categories,
  showDocuments,
  goals,
}: TodayDashboardProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  const name = displayName?.trim()
  const greeting = name
    ? t('money:today.greetingNamed', { name })
    : t('money:today.greetingNeutral')

  // The household day, formatted in the UI locale. `formatIsoDate` pins the
  // output to the exact stored day, so the rendered date can never drift off
  // the household day `useProfileToday()` resolved.
  const dateLine = t('money:today.dateLabel', {
    date: formatIsoDate(today, language, { dateStyle: 'full' }),
  })

  const totals = currencyTotalsFor(accounts.data)
  const obligations = obligationsFrom(safeToSpend.upcomingBills)
  const recent = transactions.data.slice(0, RECENT_TRANSACTIONS_LIMIT)
  const alerts = deriveTodayAlerts({
    hasAccounts: safeToSpend.hasAccounts,
    baseCurrency: safeToSpend.base,
    result: safeToSpend.result,
    overdueCount: safeToSpend.overdueCount,
    nextIncomeDueDate: safeToSpend.nextIncomeDueDate,
  })

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <PageHeader title={t('money:today.title')} description={greeting} />
        <p className="text-sm text-ink-subtle" data-testid="today-date-line">
          {dateLine}
        </p>
      </div>

      <SafeToSpendView
        data={safeToSpend}
        categories={categories}
        variant="compact"
        titleAs="h2"
      />

      <TodayAlertList alerts={alerts} language={language} />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <NetWorthCard
          totals={totals}
          language={language}
          isLoading={accounts.isLoading}
          isError={accounts.isError}
        />
        <ShortcutsCard showDocuments={showDocuments} />
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <ObligationsCard
          obligations={obligations}
          categories={categories}
          horizonEnd={safeToSpend.horizonEnd}
          language={language}
          isLoading={safeToSpend.isLoading}
          isError={safeToSpend.isError}
        />
        <div className="flex min-w-0 flex-col gap-3">{goals}</div>
      </div>

      <RecentTransactionsCard
        transactions={recent}
        accounts={accounts.data}
        categories={categories}
        language={language}
        isLoading={transactions.isLoading}
        isError={transactions.isError}
        totalAvailable={transactions.data.length}
      />
    </div>
  )
}
