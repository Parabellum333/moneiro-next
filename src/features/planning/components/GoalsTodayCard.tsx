import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Target, PiggyBank, ArrowRight } from 'lucide-react'
import { Card, EmptyState, ErrorState, LinkButton, Skeleton } from '@/components/ui'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import { useAccounts, useSavings } from '@/features/finance/useFinance'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useGoalReserved, useGoals } from '../usePlanning'
import { computeGoalProgress } from '../domain/goalProgress'
import type { GoalProgress } from '../domain/goalProgress'
import { addDays } from '../safeToSpend'
import type { SavingsGoalView } from '../model'

const PRIORITY_RANK: Record<string, number> = { high: 3, medium: 2, low: 1 }

export interface GoalsTodayCardProps {
  /**
   * Premium 1.0 Gate 8a — when there is neither an active goal nor a deposit
   * near maturity, render a real, non-promotional empty state instead of
   * nothing. Off by default so every pre-existing call site keeps its exact
   * previous behaviour (render nothing rather than take up space).
   */
  showEmpty?: boolean
  /** `h2` for a page section (Today); the pre-existing default is also `h2`
   *  — kept as a prop only so the level can follow the host page. */
  titleAs?: 'h2' | 'h3'
}

/** Today summary — the primary goal and a deposit near maturity. Renders nothing
 *  until there is real data (no invented values, no clutter). */
export function GoalsTodayCard({ showEmpty = false, titleAs = 'h2' }: GoalsTodayCardProps = {}) {
  const goals = useGoals()
  const reservedTotals = useGoalReserved()
  const accounts = useAccounts()
  const savings = useSavings()
  // Premium 1.0 Gate 1b — the same household-timezone "today" SafeToSpendCard
  // uses, so the two cards rendered together on /app/today never disagree on
  // what day it is.
  const today = useProfileToday()

  const reservedByGoal = useMemo(
    () => new Map((reservedTotals.data ?? []).map((r) => [r.goal_id!, r.reserved])),
    [reservedTotals.data],
  )
  const accountById = useMemo(
    () => new Map((accounts.data ?? []).map((a) => [a.id, a])),
    [accounts.data],
  )

  // Primary goal: highest priority, then earliest target date.
  const primary: SavingsGoalView | null = useMemo(() => {
    const active = (goals.data ?? []).filter((g) => g.status === 'active')
    if (active.length === 0) return null
    return [...active].sort((a, b) => {
      const p = (PRIORITY_RANK[b.priority] ?? 0) - (PRIORITY_RANK[a.priority] ?? 0)
      if (p !== 0) return p
      return (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999')
    })[0]!
  }, [goals.data])

  // A deposit maturing within 60 days.
  const horizon = addDays(today, 60)
  const nearDeposit = (savings.data ?? []).find(
    (s) => !s.is_archived && s.maturity_date && s.maturity_date >= today && s.maturity_date <= horizon,
  )
  const depositAccount = nearDeposit ? accountById.get(nearDeposit.account_id) : null

  const progress = primary
    ? computeGoalProgress({
        fundingMode: primary.funding_mode,
        targetAmount: primary.target_amount,
        linkedAccountBalance: primary.linked_account_id ? accountById.get(primary.linked_account_id)?.balance ?? '0' : '0',
        reservedTotal: reservedByGoal.get(primary.id) ?? '0',
      })
    : null

  return (
    <GoalsTodayView
      primary={primary}
      progress={progress}
      deposit={
        depositAccount && nearDeposit
          ? { accountName: depositAccount.name, maturityDate: nearDeposit.maturity_date! }
          : null
      }
      isError={goals.isError || accounts.isError || savings.isError || reservedTotals.isError}
      isLoading={goals.isLoading || accounts.isLoading || savings.isLoading || reservedTotals.isLoading}
      onRetry={() => {
        void Promise.all([
          goals.refetch(),
          reservedTotals.refetch(),
          accounts.refetch(),
          savings.refetch(),
        ])
      }}
      showEmpty={showEmpty}
      titleAs={titleAs}
    />
  )
}

export interface GoalsTodayViewProps extends GoalsTodayCardProps {
  primary: SavingsGoalView | null
  progress: GoalProgress | null
  deposit: { accountName: string; maturityDate: string } | null
  isError?: boolean
  isLoading?: boolean
  onRetry?: () => void
}

/**
 * Pure presentation — takes only already-derived values, so a dev harness can
 * render the real card from static fixtures with no backend at all.
 */
export function GoalsTodayView({
  primary,
  progress,
  deposit,
  isError = false,
  isLoading = false,
  onRetry,
  showEmpty = false,
  titleAs = 'h2',
}: GoalsTodayViewProps) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const navigate = useNavigate()
  const money = (v: string, cur: string) => formatMoney(v, cur, i18n.language)
  const Heading = titleAs

  if (isError) {
    return (
      <div data-today-state="error" data-today-section="goals">
        <ErrorState
          tone="warning"
          title={t('money:today.sectionErrorTitle')}
          onRetry={onRetry}
          retryLabel={t('common:retry')}
        >
          {t('money:today.sectionErrorBody')}
        </ErrorState>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div data-today-state="loading" data-today-section="goals">
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  if (!primary && !deposit) {
    if (!showEmpty) return null
    return (
      <div data-today-state="empty" data-today-section="goals">
        <EmptyState
          icon={Target}
          title={t('money:today.goalsEmptyTitle')}
          description={t('money:today.goalsEmptyBody')}
          headingLevel={titleAs === 'h2' ? 2 : 3}
          actions={
            <LinkButton to="/app/plans?tab=goals" variant="secondary">
              {t('money:today.goalsEmptyCta')}
            </LinkButton>
          }
        />
      </div>
    )
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Heading className="text-base font-semibold text-ink">{t('money:today.goalsTitle')}</Heading>
        <button
          type="button"
          onClick={() => navigate('/app/plans?tab=goals')}
          className="inline-flex min-h-touch items-center gap-1 text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {t('money:today.viewGoals')}
          <ArrowRight className="h-4 w-4 rtl-flip" aria-hidden="true" />
        </button>
      </div>

      {primary && progress && (
        <button
          type="button"
          onClick={() => navigate(`/app/plans/goals/${primary.id}`)}
          className="flex flex-col gap-2 rounded-lg border border-border p-3 text-start hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <div className="flex items-center gap-2">
            <Target className="h-5 w-5 text-primary" aria-hidden="true" />
            <span className="font-medium text-ink">{primary.title}</span>
          </div>
          {progress.percent !== null && (
            <>
              <div className="flex justify-between text-xs text-ink-muted">
                <span>{money(progress.current, primary.currency)} / {money(primary.target_amount, primary.currency)}</span>
                <span>{progress.percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-border">
                <div className="h-full rounded-full bg-primary" style={{ width: `${progress.percent}%` }} />
              </div>
            </>
          )}
        </button>
      )}

      {deposit && (
        <button
          type="button"
          onClick={() => navigate('/app/plans?tab=savings')}
          className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-start hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <div className="flex items-center gap-2">
            <PiggyBank className="h-5 w-5 text-ink-muted" aria-hidden="true" />
            <span className="text-sm text-ink">{t('money:today.depositMaturing', { name: deposit.accountName })}</span>
          </div>
          <span className="shrink-0 text-sm font-medium text-ink-muted">
            {formatIsoDate(deposit.maturityDate, i18n.language)}
          </span>
        </button>
      )}
    </Card>
  )
}
