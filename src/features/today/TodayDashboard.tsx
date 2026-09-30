import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorState, PageHeader } from '@/components/ui'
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
import { negativeAccountCount } from '@/features/planning/budgetThresholds'
import { currencyTotalsFor, obligationsFrom, RECENT_TRANSACTIONS_LIMIT } from './todayModel'

export interface TodayQuery<T> {
  isLoading: boolean
  isError: boolean
  hasStaleError?: boolean
  data: T
  onRetry?: () => void
}

/**
 * Gate 9b-e-f-b — the recent-transactions section's own query shape.
 *
 * Deliberately NOT `TodayQuery<TransactionView[]>`: that carried the whole
 * household-wide capped array, and the truncation note was derived from its
 * LENGTH. A length can only ever say "the cap was reached", which for a
 * household with exactly 100 transactions was simply wrong. `hasMore` comes
 * from the query's `limit + 1` sentinel instead, so it is measured.
 */
export interface TodayRecentTransactions {
  isLoading: boolean
  isError: boolean
  /** At most `RECENT_TRANSACTIONS_LIMIT` rows, bounded by the query itself. */
  items: TransactionView[]
  /** True only when a real further row exists beyond the ones supplied. */
  hasMore: boolean
  hasStaleError?: boolean
  onRetry?: () => void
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
  transactions: TodayRecentTransactions
  categories: CategoryView[]
  categoriesError?: boolean
  onRetryCategories?: () => void
  /**
   * Gate 12-b — `true` in Advanced. Governs the two § 6 Advanced-only Money
   * shortcuts only; every financial figure on Today is identical in both
   * modes, which is what makes this a presentation flag and not a mode switch
   * for the dashboard.
   */
  showAdvancedTools: boolean
  /**
   * The goals card. Passed in rather than mounted here so the page container
   * and the dev harness can each supply the same real component with their
   * own data source (live hooks vs. static fixture) — there is no second
   * implementation of the goals card anywhere.
   */
  goals: ReactNode
  /**
   * Track C, CI-A1 — unpaid outflows due within `BILL_ALERT_DAYS`, from the
   * bill calendar. Optional: the dev harness may omit it.
   */
  dueSoonCount?: number
  /** Track C, CI-A3 — earliest projected shortfall, from the forecast. */
  shortfall?: { currency: string; date: string; balance: string } | null
  /** Track C, CI-A7 — current-month budget categories over / near plan. */
  budgetOverCount?: number
  budgetNearCount?: number
  /**
   * Track C, CI-A6 — the spending-pace card, passed in like `goals` so the
   * dev harness can omit it or supply fixtures.
   */
  pace?: ReactNode
  /** Track C, CI-A5 — the watched-categories card, when the user has one. */
  watched?: ReactNode
  /** Track C, CI-C7 — the travel-mode banner while a trip is active. */
  travel?: ReactNode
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
  categoriesError = false,
  onRetryCategories,
  showAdvancedTools,
  goals,
  dueSoonCount,
  shortfall,
  budgetOverCount,
  budgetNearCount,
  pace,
  watched,
  travel,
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
  // The query is already bounded to this limit, so the slice normally removes
  // nothing. It stays because the display cap is this component's promise, not
  // the caller's — and if a caller ever does hand over more rows, DROPPING them
  // is itself proof that more exist, so the note must not depend on the
  // sentinel alone.
  const recent = transactions.items.slice(0, RECENT_TRANSACTIONS_LIMIT)
  const hasMoreRecent = transactions.hasMore || transactions.items.length > recent.length
  const alerts = deriveTodayAlerts({
    hasAccounts: safeToSpend.hasAccounts,
    baseCurrency: safeToSpend.base,
    result: safeToSpend.result,
    overdueCount: safeToSpend.overdueCount,
    nextIncomeDueDate: safeToSpend.nextIncomeDueDate,
    dueSoonCount,
    shortfall,
    negativeAccountCount: negativeAccountCount(accounts.data),
    budgetOverCount,
    budgetNearCount,
  })

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <PageHeader title={t('money:today.title')} description={greeting} />
        <p className="text-sm text-ink-subtle" data-testid="today-date-line">
          {dateLine}
        </p>
      </div>

      {categoriesError && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={onRetryCategories}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      )}

      {(accounts.hasStaleError || transactions.hasStaleError) && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={() => {
            if (accounts.hasStaleError) accounts.onRetry?.()
            if (transactions.hasStaleError) transactions.onRetry?.()
          }}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      )}

      {travel}

      <SafeToSpendView
        data={safeToSpend}
        categories={categories}
        variant="compact"
        titleAs="h2"
      />

      <TodayAlertList alerts={alerts} language={language} />

      {pace}

      {watched}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <NetWorthCard
          totals={totals}
          language={language}
          isLoading={accounts.isLoading}
          isError={accounts.isError}
          onRetry={accounts.onRetry}
        />
        <ShortcutsCard showAdvancedTools={showAdvancedTools} />
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <ObligationsCard
          obligations={obligations}
          categories={categories}
          horizonEnd={safeToSpend.horizonEnd}
          language={language}
          isLoading={safeToSpend.isLoading}
          isError={safeToSpend.isError}
          onRetry={safeToSpend.retry}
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
        hasMore={hasMoreRecent}
        onRetry={transactions.onRetry}
      />
    </div>
  )
}
