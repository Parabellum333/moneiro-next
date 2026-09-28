import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { RotateCcw, Target, Plus } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Modal, Skeleton } from '@/components/ui'
import type { BadgeTone } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney, toMinorUnits } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { useAccounts, useHouseholdRole } from '@/features/finance/useFinance'
import {
  useArchiveGoal,
  useGoalReserved,
  useGoals,
  useSaveGoal,
  useRestoreGoal,
} from '../usePlanning'
import { useGoalAccountReserveTotals } from '../usePlanningHistory'
import type { GoalStatus, SavingsGoalView } from '../model'
import { computeGoalProgress } from '../domain/goalProgress'
import { GoalWizard } from './GoalWizard'
import { GoalReserveModal } from './GoalReserveModal'
import type { ReserveMode } from './GoalReserveModal'
import { EmergencyFundPanel } from './EmergencyFundPanel'
import { ContributionPlanModal } from './ContributionPlanModal'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'

const STATUS_TONE: Record<GoalStatus, BadgeTone> = {
  active: 'positive',
  paused: 'warning',
  completed: 'neutral',
  archived: 'neutral',
}

export function GoalsTab() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'savings'])
  const navigate = useNavigate()
  const goals = useGoals()
  const reservedTotals = useGoalReserved()
  const reserveTotalsByAccount = useGoalAccountReserveTotals()
  const accounts = useAccounts()
  const role = useHouseholdRole()
  const save = useSaveGoal()
  const archiveGoal = useArchiveGoal()
  const restoreGoal = useRestoreGoal()
  const planLimitGate = usePlanLimitGate()

  const [wizardFor, setWizardFor] = useState<SavingsGoalView | null | 'new'>(null)
  const [reserveModal, setReserveModal] = useState<{ goal: SavingsGoalView; mode: ReserveMode } | null>(null)
  const [confirmComplete, setConfirmComplete] = useState<SavingsGoalView | null>(null)
  const [contribFor, setContribFor] = useState<SavingsGoalView | null>(null)

  const canWrite = role.data != null && role.data !== 'viewer'
  const money = (v: string, cur: string) => formatMoney(v, cur, i18n.language)
  const day = (v: string | null) => formatIsoDate(v, i18n.language)

  const reservedByGoal = useMemo(
    () => new Map((reservedTotals.data ?? []).map((r) => [r.goal_id!, r.reserved])),
    [reservedTotals.data],
  )
  const accountById = useMemo(
    () => new Map((accounts.data ?? []).map((a) => [a.id, a])),
    [accounts.data],
  )

  /** Whole-ledger reserved amount per (goal, account), computed by PostgreSQL. */
  const reservedByGoalAccount = useMemo(() => {
    const map = new Map<string, bigint>()
    for (const total of reserveTotalsByAccount.data ?? []) {
      map.set(`${total.goal_id}|${total.account_id}`, toMinorUnits(total.reserved))
    }
    return map
  }, [reserveTotalsByAccount.data])

  const updateStatus = (goal: SavingsGoalView, status: GoalStatus, onError?: (e: unknown) => void) => {
    save.mutate(
      {
        goalId: goal.id,
        householdId: '',
        title: goal.title,
        goalType: goal.goal_type,
        currency: goal.currency,
        targetAmount: goal.target_amount,
        fundingMode: goal.funding_mode,
        priority: goal.priority,
        targetDate: goal.target_date,
        linkedAccountId: goal.linked_account_id,
        includeInSafeToSpend: goal.include_in_safe_to_spend,
        emergencyMonths: goal.emergency_months,
        status,
        note: goal.note,
      },
      onError ? { onError } : undefined,
    )
  }

  // Reactivation is gated exactly like creation (6A.3b) — the client
  // pre-check is a UX optimization only, the database trigger (6A.3a) stays
  // authoritative; see the onError above for the real rejection path.
  const reactivateGoal = (goal: SavingsGoalView) => {
    const activeCount = (goals.data ?? []).filter((g) => g.status === 'active').length
    if (!planLimitGate.checkActiveCount('goals', activeCount)) return
    updateStatus(goal, 'active', (e) => planLimitGate.handleError(e))
  }

  const isLoading = goals.isLoading
    || reservedTotals.isLoading
    || accounts.isLoading
    || reserveTotalsByAccount.isLoading
    || role.isLoading
  const hasLoadError = goals.isError
    || reservedTotals.isError
    || accounts.isError
    || reserveTotalsByAccount.isError
    || role.isError

  if (isLoading) {
    return <div className="flex flex-col gap-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /></div>
  }
  if (hasLoadError) {
    return (
      <ErrorState
        title={t('common:errorTitle')}
        onRetry={() => {
          void Promise.all([
            goals.refetch(),
            reservedTotals.refetch(),
            accounts.refetch(),
            reserveTotalsByAccount.refetch(),
            role.refetch(),
          ])
        }}
        retryLabel={t('common:retry')}
      >
        {t('common:loadError')}
      </ErrorState>
    )
  }

  const visible = goals.data ?? []

  return (
    <div className="flex flex-col gap-6">
      {(archiveGoal.isError || restoreGoal.isError) && (
        <Alert tone="danger">{t('common:saveError')}</Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">{t('savings:goal.title')}</h2>
        {canWrite && (
          <Button leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />} onClick={() => setWizardFor('new')}>
            {t('savings:goal.add')}
          </Button>
        )}
      </div>

      {visible.length === 0 ? (
        <EmptyState icon={Target} title={t('savings:goal.empty')} description={t('savings:goal.emptyBody')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((goal) => {
            const linked = goal.linked_account_id ? accountById.get(goal.linked_account_id) : null
            const reservedTotal = reservedByGoal.get(goal.id) ?? '0'
            const progress = computeGoalProgress({
              fundingMode: goal.funding_mode,
              targetAmount: goal.target_amount,
              linkedAccountBalance: linked?.balance ?? '0',
              reservedTotal,
            })
            const isVirtual = goal.funding_mode === 'virtual_reserve'
            const releaseOptions = (accounts.data ?? [])
              .map((a) => {
                const reserved = reservedByGoalAccount.get(`${goal.id}|${a.id}`) ?? 0n
                return reserved > 0n
                  ? { value: a.id, label: `${a.name} · ${money(String(Number(reserved) / 10000), goal.currency)}`, reserved: String(Number(reserved) / 10000) }
                  : null
              })
              .filter((x): x is NonNullable<typeof x> => x !== null)
            const reserveOptions = (accounts.data ?? [])
              .filter((a) => !a.is_archived && !a.is_liability && a.currency === goal.currency)
              .map((a) => ({ value: a.id, label: `${a.name} · ${money(a.balance, a.currency)}` }))

            return (
              <li key={goal.id}>
                <Card elevation="plain" className="flex flex-col gap-4 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="truncate text-base font-medium text-ink">{goal.title}</span>
                      <div className="flex flex-wrap gap-2">
                        <Badge tone="neutral">{tk(t, `savings:goal.types.${goal.goal_type}`)}</Badge>
                        <Badge tone={STATUS_TONE[goal.status]}>{tk(t, `savings:goal.statuses.${goal.status}`)}</Badge>
                        <Badge tone="neutral">{tk(t, `savings:goal.priorities.${goal.priority}`)}</Badge>
                        {isVirtual ? (
                          <Badge tone="neutral">{t('savings:goal.funding.virtual_reserve')}</Badge>
                        ) : (
                          <Badge tone="neutral">{linked?.name ?? t('savings:goal.funding.dedicated_account')}</Badge>
                        )}
                      </div>
                    </div>
                    <Button variant="secondary" onClick={() => navigate(`/app/plans/goals/${goal.id}`)}>
                      {t('savings:goal.details')}
                    </Button>
                  </div>

                  {progress.percent !== null && (
                    <div>
                      <div className="mb-1 flex justify-between text-xs text-ink-muted">
                        <span>{money(progress.current, goal.currency)} / {money(goal.target_amount, goal.currency)}</span>
                        <span>{progress.percent}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-border">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${progress.percent}%` }} />
                      </div>
                    </div>
                  )}

                  <dl className="flex flex-col gap-1 text-sm">
                    <div className="flex justify-between"><dt className="text-ink-muted">{t('savings:goal.remaining')}</dt><dd className="font-medium text-ink">{money(progress.remaining, goal.currency)}</dd></div>
                    {goal.target_date && (
                      <div className="flex justify-between"><dt className="text-ink-muted">{t('savings:goal.targetDate')}</dt><dd className="font-medium text-ink">{day(goal.target_date)}</dd></div>
                    )}
                  </dl>

                  {goal.goal_type === 'emergency_fund' && (
                    <EmergencyFundPanel goal={goal} current={progress.current} canWrite={canWrite} />
                  )}

                  {canWrite && goal.status === 'archived' && (
                    <Button
                      variant="secondary"
                      leadingIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => restoreGoal.mutate(goal.id, { onError: (e) => planLimitGate.handleError(e) })}
                    >
                      {t('savings:goal.restore')}
                    </Button>
                  )}
                  {canWrite && goal.status !== 'completed' && goal.status !== 'archived' && (
                    <div className="flex flex-wrap items-center gap-2">
                      {isVirtual && (
                        <>
                          <Button onClick={() => setReserveModal({ goal, mode: 'reserve' })}>{t('savings:goal.reserveNow')}</Button>
                          <Button variant="secondary" disabled={releaseOptions.length === 0} onClick={() => setReserveModal({ goal, mode: 'release' })}>{t('savings:goal.release')}</Button>
                        </>
                      )}
                      {!isVirtual && (
                        <Button variant="secondary" onClick={() => setContribFor(goal)}>{t('savings:contrib.title')}</Button>
                      )}
                      <Button variant="secondary" onClick={() => setWizardFor(goal)}>{t('common:edit')}</Button>
                      {goal.status === 'active' ? (
                        <Button variant="ghost" onClick={() => updateStatus(goal, 'paused')}>{t('savings:goal.pause')}</Button>
                      ) : (
                        <Button variant="ghost" onClick={() => reactivateGoal(goal)}>{t('savings:goal.reactivate')}</Button>
                      )}
                      <Button
                        variant="ghost"
                        onClick={() => (progress.reached ? updateStatus(goal, 'completed') : setConfirmComplete(goal))}
                      >
                        {t('savings:goal.markComplete')}
                      </Button>
                      <Button variant="ghost" onClick={() => archiveGoal.mutate(goal.id)}>{t('savings:goal.archive')}</Button>
                    </div>
                  )}
                  {reserveModal?.goal.id === goal.id && (
                    <GoalReserveModal
                      open
                      onClose={() => setReserveModal(null)}
                      goal={goal}
                      mode={reserveModal.mode}
                      accountOptions={reserveModal.mode === 'reserve' ? reserveOptions : releaseOptions}
                    />
                  )}
                  {contribFor?.id === goal.id && (
                    <ContributionPlanModal open onClose={() => setContribFor(null)} goal={goal} />
                  )}
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      {wizardFor && (
        <GoalWizard
          open
          onClose={() => setWizardFor(null)}
          goal={wizardFor === 'new' ? null : wizardFor}
          reservedTotal={wizardFor !== 'new' ? reservedByGoal.get(wizardFor.id) ?? '0' : null}
        />
      )}

      {confirmComplete && (
        <Modal
          open
          onClose={() => setConfirmComplete(null)}
          title={t('savings:goal.confirmCompleteTitle')}
          closeLabel={t('common:close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirmComplete(null)}>{t('common:cancel')}</Button>
              <Button onClick={() => { updateStatus(confirmComplete, 'completed'); setConfirmComplete(null) }}>{t('savings:goal.markComplete')}</Button>
            </>
          }
        >
          <Alert tone="warning">{t('savings:goal.confirmCompleteBody')}</Alert>
        </Modal>
      )}

      {planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </div>
  )
}
