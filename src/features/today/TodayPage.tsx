import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Wallet,
  Landmark,
  CalendarClock,
  ReceiptText,
  Target,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button, Card, Skeleton } from '@/components/ui'
import { useProfile } from '@/features/profile/useProfile'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useAccounts, useCategories } from '@/features/finance/useFinance'
import { GoalsTodayCard } from '@/features/planning/components/GoalsTodayCard'
import { useSafeToSpend } from '@/features/planning/useSafeToSpend'
import { useBillCalendar } from '@/features/planning/useBillCalendar'
import { useSpendingPace } from '@/features/planning/useSpendingPace'
import { useCashflowForecast } from '@/features/planning/useCashflowForecast'
import { useCurrentBudget } from '@/features/planning/useCurrentBudget'
import { budgetThresholds } from '@/features/planning/budgetThresholds'
import { SpendingPaceCard } from './components/SpendingPaceCard'
import { WatchedCategoriesCard } from './components/WatchedCategoriesCard'
import { useWatchedCategories } from './useWatchedCategories'
import { useTravelMode } from '@/features/finance/useTravelMode'
import { TravelBanner } from './components/TravelBanner'
import { categoryLabel } from '@/features/finance/model'
import { tk } from '@/i18n/tk'
import { TodayDashboard } from './TodayDashboard'
import { useDisplayMode } from '@/features/displayMode/useDisplayMode'
import { useTodayTransactions } from './useTodayTransactions'

const ONBOARDING_TOTAL = 3

/**
 * Premium 1.0 Gate 8a — Today, the household's financial centre.
 *
 * This file is a CONTAINER only: it reads the app's existing hooks and hands
 * their results to `TodayDashboard`, which is pure and prop-driven. In
 * particular it performs no financial arithmetic of its own —
 * `safeToSpend.ts` (through `useSafeToSpend()`) stays the single source of
 * the Safe-to-Spend calculation, and no simplified second version of it
 * exists anywhere under `src/features/today/` (asserted by
 * `todayFinancialContract.test.ts`).
 *
 * Every data source is an existing, household-scoped query. See
 * `docs/today-dashboard.md` for the section → source → scope → limit →
 * timezone → currency matrix.
 *
 * Gate 9b-e-f-b replaced the recent-transactions source: `useTransactions()`
 * fetched the newest 100 rows of the household so this page could render 6.
 * `useTodayTransactions()` asks `list_transactions_page` for exactly 6 with a
 * `+1` sentinel, which both cuts the payload and gives the list a TOTAL order
 * — `(occurred_at, created_at)` alone is non-unique in real data, so which six
 * rows appeared here was not previously stable. No migration and no RPC change
 * was needed: the function Gate 9b-e-e-b added for Money is reused as is.
 */
export function TodayPage() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const profile = useProfile()
  const displayMode = useDisplayMode()
  const accountsQuery = useAccounts()
  // Gate 9b-e-f-b — a bounded 6+1 read, not the household-wide capped list.
  const recentTransactions = useTodayTransactions()
  const categoriesQuery = useCategories()
  const safeToSpend = useSafeToSpend()
  const billCalendar = useBillCalendar()
  const spendingPace = useSpendingPace()
  const forecast = useCashflowForecast()
  const currentBudget = useCurrentBudget()
  const watchedCategories = useWatchedCategories()
  const travelMode = useTravelMode()
  const thresholds = budgetThresholds(currentBudget.isError ? [] : currentBudget.rows)
  // The single household "today" (Gate 1/1b/1d) — the very same value
  // `useSafeToSpend()` and `GoalsTodayCard` derive their own dates from, so
  // nothing on this page can disagree about what day it is.
  const today = useProfileToday()

  const accounts = accountsQuery.data ?? []
  const hasActiveAccount = accounts.some((a) => !a.is_archived)
  const accountsPending = accountsQuery.isLoading || accountsQuery.isPending
  const accountsInitialError = accountsQuery.isError && accountsQuery.data === undefined

  const displayName = profile.data?.display_name?.trim() ?? null
  const greeting = displayName
    ? t('money:today.greetingNamed', { name: displayName })
    : t('money:today.greetingNeutral')

  // The accounts query is what decides between the first-run branch and the
  // dashboard, so it is the only one whose pending/failed state is handled
  // here rather than inside a section. A FAILED accounts query never falls
  // through to the first-run branch: "we could not load your accounts" and
  // "you have no accounts" are different facts, and showing the second for
  // the first would be a lie.
  if (accountsPending && !accountsInitialError) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  if (!accountsInitialError && !hasActiveAccount) {
    return <TodayFirstRun greeting={greeting} />
  }

  return (
    <TodayDashboard
      displayName={displayName}
      today={today}
      language={i18n.language}
      safeToSpend={safeToSpend}
      accounts={{
        isLoading: accountsPending,
        isError: accountsInitialError,
        hasStaleError: accountsQuery.isError && accountsQuery.data !== undefined,
        data: accounts,
        onRetry: () => {
          void accountsQuery.refetch()
        },
      }}
      transactions={recentTransactions}
      categories={categoriesQuery.data ?? []}
      categoriesError={categoriesQuery.isError}
      onRetryCategories={() => {
        void categoriesQuery.refetch()
      }}
      showAdvancedTools={displayMode.isVisible('statements.nav')}
      goals={<GoalsTodayCard showEmpty />}
      dueSoonCount={billCalendar.isError ? 0 : billCalendar.dueSoon.length}
      shortfall={forecast.isError ? null : forecast.shortfall}
      budgetOverCount={thresholds.over.length}
      budgetNearCount={thresholds.near.length}
      travel={
        travelMode.travel ? (
          <TravelBanner travel={travelMode.travel} language={i18n.language} onStop={travelMode.stop} />
        ) : undefined
      }
      watched={
        watchedCategories.hasWatchlist ? (
          <WatchedCategoriesCard
            watchedIds={watchedCategories.watchedIds}
            rows={watchedCategories.rows}
            labelFor={(id) => {
              const category = (categoriesQuery.data ?? []).find((c) => c.id === id)
              return category ? categoryLabel(category, (k) => tk(t, k)) : ''
            }}
            language={i18n.language}
            isLoading={watchedCategories.isLoading}
            isError={watchedCategories.isError}
            onRetry={watchedCategories.retry}
          />
        ) : undefined
      }
      pace={
        <SpendingPaceCard
          pace={spendingPace.pace}
          language={i18n.language}
          isLoading={spendingPace.isLoading}
          isError={spendingPace.isError}
          onRetry={spendingPace.retry}
        />
      }
    />
  )
}

/**
 * Unchanged honest onboarding for a brand-new user (no data yet).
 *
 * Exported (Gate 8a) so the dev-only Today preview can render this exact
 * branch instead of a lookalike copy — it lives in the same module that is
 * already statically imported by the router, so exporting it adds nothing to
 * any production chunk.
 */
export function TodayFirstRun({ greeting }: { greeting: string }) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const navigate = useNavigate()

  const steps = [
    { key: 'account', label: t('money:today.stepAccount') },
    { key: 'transactions', label: t('money:today.stepTransactions') },
    { key: 'safe', label: t('money:today.stepSafeToSpend') },
  ]
  const benefits: { key: string; icon: LucideIcon; label: string }[] = [
    { key: 'balance', icon: Landmark, label: t('money:today.benefitBalance') },
    { key: 'available', icon: CalendarClock, label: t('money:today.benefitAvailable') },
    { key: 'bills', icon: ReceiptText, label: t('money:today.benefitBills') },
    { key: 'goals', icon: Target, label: t('money:today.benefitGoals') },
  ]

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <span className="text-sm font-medium text-ink-muted">{greeting}</span>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          {t('money:today.onboardingTitle')}
        </h1>
        <p className="text-base text-ink-muted sm:text-lg">
          {t('money:today.onboardingSubtitle')}
        </p>
      </header>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <Card className="flex flex-col gap-5 p-6 sm:p-8">
          <span className="inline-flex w-fit items-center rounded-full bg-primary-soft px-3 py-1 text-sm font-medium text-primary">
            {t('money:today.stepIndicator', { current: 1, total: ONBOARDING_TOTAL })}
          </span>
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-ink">
              {t('money:today.accountStepTitle')}
            </h2>
            <p className="text-base text-ink-muted">{t('money:today.accountStepBody')}</p>
          </div>
          <div className="flex flex-col gap-3">
            <Button
              size="lg"
              fullWidth
              leadingIcon={<Wallet className="h-5 w-5" aria-hidden="true" />}
              onClick={() => navigate('/app/money')}
            >
              {t('money:today.ctaAddAccount')}
            </Button>
          </div>
        </Card>

        <Card className="flex flex-col gap-5 p-6 sm:p-8">
          <h2 className="text-base font-semibold text-ink">{t('money:today.stepsTitle')}</h2>
          <ol className="flex flex-col gap-5">
            {steps.map((step, index) => (
              <li key={step.key} className="flex items-start gap-4">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
                  {index + 1}
                </span>
                <span className="pt-1.5 text-base text-ink">{step.label}</span>
              </li>
            ))}
          </ol>
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight text-ink">
          {t('money:today.benefitsTitle')}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {benefits.map(({ key, icon: Icon, label }) => (
            <Card key={key} className="flex items-center gap-4 p-4" elevation="plain">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-positive-soft text-positive">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-base font-medium text-ink">{label}</span>
            </Card>
          ))}
        </div>
      </section>
    </div>
  )
}
