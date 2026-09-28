import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight } from 'lucide-react'
import { Alert, BackLink, Badge, Button, Card, Modal, Skeleton } from '@/components/ui'
import type { BadgeTone } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { currencyDecimals, formatMoney, toMinorUnits } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { useAccounts, useHouseholdRole, useSavings } from '@/features/finance/useFinance'
import { TransferFormModal } from '@/features/finance/components/TransferFormModal'
import { useProfileToday } from '@/features/profile/useProfileToday'
import {
  useArchiveGoal,
  useArchiveReserveEvent,
  useGoalReserved,
  useGoals,
  useRecurringRules,
  useSaveGoal,
  useRestoreGoal,
  useRestoreReserveEvent,
} from '../usePlanning'
import { useGoalAccountReserveTotals, useGoalReserveEventsPage } from '../usePlanningHistory'
import type { GoalStatus } from '../model'
import { computeGoalProgress } from '../domain/goalProgress'
import { goalProjection } from '../domain/savingsProjectionEngine'
import { GoalWizard } from './GoalWizard'
import { GoalReserveModal } from './GoalReserveModal'
import type { ReserveMode } from './GoalReserveModal'
import { ContributionPlanModal } from './ContributionPlanModal'
import { EmergencyFundPanel } from './EmergencyFundPanel'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'

const STATUS_TONE: Record<GoalStatus, BadgeTone> = {
  active: 'positive',
  paused: 'warning',
  completed: 'neutral',
  archived: 'neutral',
}
const CONTRIB_PER_YEAR: Record<string, number> = { weekly: 52, biweekly: 26, monthly: 12, quarterly: 4, yearly: 1 }

export function GoalDetailPage() {
  const { goalId } = useParams()
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts', 'savings'])
  const goals = useGoals()
  const reservedTotals = useGoalReserved()
  const reserveEvents = useGoalReserveEventsPage(goalId)
  const reserveTotalsByAccount = useGoalAccountReserveTotals()
  const accounts = useAccounts()
  const savings = useSavings()
  const rules = useRecurringRules()
  const role = useHouseholdRole()
  const save = useSaveGoal()
  const archiveGoal = useArchiveGoal()
  const restoreGoal = useRestoreGoal()
  const archiveEvent = useArchiveReserveEvent()
  const restoreEvent = useRestoreReserveEvent()
  const planLimitGate = usePlanLimitGate()
  // Premium 1.0 Gate 1b — the household's own reporting day for the
  // target-periods projection below.
  const today = useProfileToday()

  const [editOpen, setEditOpen] = useState(false)
  const [reserveModal, setReserveModal] = useState<ReserveMode | null>(null)
  const [contribOpen, setContribOpen] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)
  const [confirmComplete, setConfirmComplete] = useState(false)
  const [archiveEventId, setArchiveEventId] = useState<string | null>(null)

  const canWrite = role.data != null && role.data !== 'viewer'
  const goal = (goals.data ?? []).find((g) => g.id === goalId) ?? null
  const money = (v: string, cur = goal?.currency ?? 'RON') => formatMoney(v, cur, i18n.language)
  const day = (v: string | null) => formatIsoDate(v, i18n.language)

  const linked = goal?.linked_account_id ? (accounts.data ?? []).find((a) => a.id === goal.linked_account_id) ?? null : null
  const reservedTotal = reservedTotals.data?.find((r) => r.goal_id === goalId)?.reserved ?? '0'
  const events = useMemo(
    () => reserveEvents.rows,
    [reserveEvents.rows],
  )
  const plan = (rules.data ?? []).find((r) => r.goal_id === goalId && r.status === 'active') ?? null

  if (goals.isLoading || accounts.isLoading || reserveTotalsByAccount.isLoading) {
    return <div className="flex flex-col gap-4"><Skeleton className="h-8 w-40" /><Skeleton className="h-40 w-full" /></div>
  }
  if (goals.isError) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink to="/app/plans?tab=goals">{t('savings:goal.backToGoals')}</BackLink>
        <Alert tone="danger" title={t('common:errorTitle')}>
          <Button variant="secondary" onClick={() => goals.refetch()}>{t('common:retry')}</Button>
        </Alert>
      </div>
    )
  }
  if (reserveTotalsByAccount.isError) {
    return <Alert tone="danger">{t('common:loadError')}</Alert>
  }
  if (!goal) {
    return <div className="flex flex-col gap-4"><BackLink to="/app/plans?tab=goals">{t('savings:goal.backToGoals')}</BackLink><Alert tone="warning">{t('savings:goal.notFound')}</Alert></div>
  }

  const progress = computeGoalProgress({
    fundingMode: goal.funding_mode,
    targetAmount: goal.target_amount,
    linkedAccountBalance: linked?.balance ?? '0',
    reservedTotal,
  })
  const isVirtual = goal.funding_mode === 'virtual_reserve'
  const decimals = currencyDecimals(goal.currency)

  // Projection with (linked savings rate) and without interest.
  const detail = linked ? (savings.data ?? []).find((s) => s.account_id === linked.id && !s.is_archived) : undefined
  const contribPerYear = plan ? CONTRIB_PER_YEAR[plan.frequency] ?? 12 : 12
  const targetPeriods = goal.target_date
    ? Math.max(1, (() => {
        const [ty, tm] = goal.target_date.split('-').map(Number)
        const [ny, nm] = today.split('-').map(Number)
        return (ty! - ny!) * 12 + (tm! - nm!)
      })())
    : null
  const proj = goalProjection(
    {
      target: goal.target_amount,
      current: progress.current,
      contributionPerPeriod: plan?.amount ?? null,
      annualRate: detail?.apy ?? null,
      rateKind: detail?.rate_kind ?? undefined,
      compounding: detail?.compounding ?? undefined,
      contributionsPerYear: contribPerYear,
      currencyDecimals: decimals,
    },
    targetPeriods,
  )

  const reserveOptions = (accounts.data ?? [])
    .filter((a) => !a.is_archived && !a.is_liability && a.currency === goal.currency)
    .map((a) => ({ value: a.id, label: `${a.name} · ${money(a.balance, a.currency)}` }))
  const releaseOptions = (() => {
    const byAccount = new Map<string, bigint>()
    for (const total of reserveTotalsByAccount.data ?? []) {
      if (total.goal_id === goal.id) byAccount.set(total.account_id, toMinorUnits(total.reserved))
    }
    return (accounts.data ?? [])
      .filter((a) => (byAccount.get(a.id) ?? 0n) > 0n)
      .map((a) => ({ value: a.id, label: a.name, reserved: money(String(Number(byAccount.get(a.id)) / 10000), goal.currency) as string }))
  })()

  const updateStatus = (status: GoalStatus, onError?: (e: unknown) => void) => save.mutate(
    {
      goalId: goal.id, householdId: '', title: goal.title, goalType: goal.goal_type, currency: goal.currency,
      targetAmount: goal.target_amount, fundingMode: goal.funding_mode, priority: goal.priority,
      targetDate: goal.target_date, linkedAccountId: goal.linked_account_id, includeInSafeToSpend: goal.include_in_safe_to_spend,
      emergencyMonths: goal.emergency_months, status, note: goal.note,
    },
    onError ? { onError } : undefined,
  )

  // Reactivation is gated exactly like creation (6A.3b) — the client
  // pre-check is a UX optimization only, the database trigger (6A.3a) stays
  // authoritative; see the onError above for the real rejection path.
  const reactivateGoal = () => {
    const activeCount = (goals.data ?? []).filter((g) => g.status === 'active').length
    if (!planLimitGate.checkActiveCount('goals', activeCount)) return
    updateStatus('active', (e) => planLimitGate.handleError(e))
  }

  return (
    <div className="flex flex-col gap-6">
      {(archiveGoal.isError || restoreGoal.isError || archiveEvent.isError || restoreEvent.isError) && (
        <Alert tone="danger">{t('common:saveError')}</Alert>
      )}
      <BackLink to="/app/plans?tab=goals">{t('savings:goal.backToGoals')}</BackLink>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{goal.title}</h1>
          <div className="flex flex-wrap gap-2">
            <Badge tone="neutral">{tk(t, `savings:goal.types.${goal.goal_type}`)}</Badge>
            <Badge tone={STATUS_TONE[goal.status]}>{tk(t, `savings:goal.statuses.${goal.status}`)}</Badge>
            <Badge tone="neutral">{tk(t, `savings:goal.priorities.${goal.priority}`)}</Badge>
            <Badge tone="neutral">{tk(t, `savings:goal.funding.${goal.funding_mode}`)}</Badge>
          </div>
        </div>
      </header>

      {goal.status === 'archived' && <Alert tone="info">{t('savings:goal.archivedNote')}</Alert>}

      <Card elevation="plain" className="flex flex-col gap-3 p-4">
        {progress.percent !== null && (
          <div>
            <div className="mb-1 flex justify-between text-sm text-ink-muted">
              <span>{money(progress.current)} / {money(goal.target_amount)}</span>
              <span>{progress.percent}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-border">
              <div className="h-full rounded-full bg-primary" style={{ width: `${progress.percent}%` }} />
            </div>
          </div>
        )}
        <dl className="flex flex-col gap-1 text-sm">
          <Row label={t('savings:goal.remaining')} value={money(progress.remaining)} />
          {goal.target_date && <Row label={t('savings:goal.targetDate')} value={day(goal.target_date)} />}
          {linked && <Row label={t('savings:goal.account')} value={linked.name} />}
          {proj.requiredPerPeriod && targetPeriods && <Row label={t('savings:goal.recommendedContribution')} value={money(proj.requiredPerPeriod)} />}
        </dl>
      </Card>

      {/* Projection with and without interest. */}
      <Section title={t('savings:goal.projectionTitle')}>
        <Card elevation="plain" className="flex flex-col gap-2 p-4 text-sm">
          <Row label={t('savings:goal.withoutInterest')} value={proj.periodsToReachNoInterest !== null ? t('savings:goal.periods', { count: proj.periodsToReachNoInterest }) : '—'} />
          {detail ? (
            <Row label={t('savings:goal.withInterest')} value={proj.periodsToReach !== null ? t('savings:goal.periods', { count: proj.periodsToReach }) : '—'} />
          ) : (
            <p className="text-xs text-ink-subtle">{t('savings:goal.noRateForInterest')}</p>
          )}
          {detail?.rate_type === 'variable' && <p className="text-xs text-ink-subtle">{t('debts:contract.rateChange.lastRateAssumption')}</p>}
          <p className="text-xs text-ink-subtle">{t('debts:contract.assumptionEstimate')}</p>
          <p className="text-xs text-ink-subtle">{t('money:calc.assumptionNotAdvice')}</p>
        </Card>
      </Section>

      {goal.goal_type === 'emergency_fund' && (
        <Section title={t('savings:emergency.title')}>
          <EmergencyFundPanel goal={goal} current={progress.current} canWrite={canWrite} />
        </Section>
      )}

      {plan && (
        <Section title={t('savings:contrib.title')}>
          <Card elevation="plain" className="flex items-center justify-between gap-3 p-4 text-sm">
            <span className="text-ink">{money(plan.amount)} · {tk(t, `common:frequency.${plan.frequency}`)}</span>
            {plan.include_in_safe_to_spend && <Badge tone="neutral">{t('savings:contrib.included')}</Badge>}
          </Card>
        </Section>
      )}

      {/* Reservation history (virtual goals). */}
      {isVirtual && (
        <Section title={t('savings:goal.reserveHistory')}>
          {reserveEvents.isError ? (
            <div className="flex flex-col gap-2">
              <Alert tone="danger">{t('common:loadError')}</Alert>
              <Button variant="secondary" onClick={reserveEvents.retry}>{t('common:retry')}</Button>
            </div>
          ) : reserveEvents.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : events.length === 0 ? (
            <p className="text-sm text-ink-subtle">{t('savings:goal.noReserveEvents')}</p>
          ) : (
            <div className="flex flex-col gap-3">
              <ul className="flex flex-col gap-2">
                {events.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
                    <div className="flex min-w-0 flex-col">
                      <span className="text-ink">{day(e.occurred_at)} · {tk(t, `savings:goal.event_${e.event_type}`)}</span>
                      {e.note && <span className="truncate text-xs text-ink-muted">{e.note}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={e.is_archived ? 'text-ink-subtle line-through' : 'font-medium text-ink'}>{money(e.amount, e.currency)}</span>
                      {e.is_archived ? (
                        <>
                          <Badge tone="neutral">{t('savings:goal.archivedEvent')}</Badge>
                          {canWrite && <button type="button" onClick={() => restoreEvent.mutate(e.id)} className="min-h-touch text-xs font-medium text-primary hover:underline">{t('savings:goal.restore')}</button>}
                        </>
                      ) : canWrite ? (
                        <button type="button" onClick={() => setArchiveEventId(e.id)} className="min-h-touch text-xs font-medium text-danger hover:underline">{t('savings:goal.archive')}</button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
              {reserveEvents.isNextPageError && <Alert tone="danger">{t('common:loadError')}</Alert>}
              {(reserveEvents.hasNextPage || reserveEvents.isNextPageError) && (
                <Button
                  variant="secondary"
                  loading={reserveEvents.isFetchingNextPage}
                  onClick={reserveEvents.fetchNextPage}
                >
                  {reserveEvents.isNextPageError ? t('common:retry') : t('debts:debtPay.loadMore')}
                </Button>
              )}
            </div>
          )}
        </Section>
      )}

      {/* Actions. */}
      {canWrite && goal.status !== 'archived' && (
        <div className="flex flex-wrap items-center gap-2">
          {isVirtual ? (
            <>
              <Button onClick={() => setReserveModal('reserve')}>{t('savings:goal.reserveNow')}</Button>
              <Button variant="secondary" disabled={releaseOptions.length === 0} onClick={() => setReserveModal('release')}>{t('savings:goal.release')}</Button>
            </>
          ) : (
            <>
              <Button leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />} onClick={() => setTransferOpen(true)}>{t('savings:goal.addMoney')}</Button>
              <Button variant="secondary" onClick={() => setContribOpen(true)}>{t('savings:contrib.title')}</Button>
            </>
          )}
          <Button variant="secondary" onClick={() => setEditOpen(true)}>{t('common:edit')}</Button>
          {goal.status === 'active' ? (
            <Button variant="ghost" onClick={() => updateStatus('paused')}>{t('savings:goal.pause')}</Button>
          ) : goal.status === 'paused' ? (
            <Button variant="ghost" onClick={() => reactivateGoal()}>{t('savings:goal.reactivate')}</Button>
          ) : null}
          {goal.status !== 'completed' && (
            <Button variant="ghost" onClick={() => (progress.reached ? updateStatus('completed') : setConfirmComplete(true))}>{t('savings:goal.markComplete')}</Button>
          )}
          <Button variant="ghost" onClick={() => archiveGoal.mutate(goal.id)}>{t('savings:goal.archive')}</Button>
        </div>
      )}
      {canWrite && goal.status === 'archived' && (
        <Button variant="secondary" onClick={() => restoreGoal.mutate(goal.id, { onError: (e) => planLimitGate.handleError(e) })}>
          {t('savings:goal.restore')}
        </Button>
      )}

      <GoalWizard open={editOpen} onClose={() => setEditOpen(false)} goal={goal} reservedTotal={reservedTotal} />
      {reserveModal && (
        <GoalReserveModal open onClose={() => setReserveModal(null)} goal={goal} mode={reserveModal} accountOptions={reserveModal === 'reserve' ? reserveOptions : releaseOptions} />
      )}
      {contribOpen && <ContributionPlanModal open onClose={() => setContribOpen(false)} goal={goal} />}
      {transferOpen && linked && (
        <TransferFormModal
          open
          onClose={() => setTransferOpen(false)}
          accounts={(accounts.data ?? []).filter((a) => !a.is_archived)}
          initialValues={{ toAccountId: linked.id, fromAmount: proj.requiredPerPeriod ?? undefined, description: goal.title }}
        />
      )}
      {confirmComplete && (
        <Modal open onClose={() => setConfirmComplete(false)} title={t('savings:goal.confirmCompleteTitle')} closeLabel={t('common:close')}
          footer={<><Button variant="secondary" onClick={() => setConfirmComplete(false)}>{t('common:cancel')}</Button><Button onClick={() => { updateStatus('completed'); setConfirmComplete(false) }}>{t('savings:goal.markComplete')}</Button></>}>
          <Alert tone="warning">{t('savings:goal.confirmCompleteBody')}</Alert>
        </Modal>
      )}
      {archiveEventId && (
        <Modal open onClose={() => setArchiveEventId(null)} title={t('savings:goal.archive')} closeLabel={t('common:close')}
          footer={<><Button variant="secondary" onClick={() => setArchiveEventId(null)}>{t('common:cancel')}</Button><Button variant="danger" loading={archiveEvent.isPending} onClick={() => archiveEvent.mutate(archiveEventId, { onSuccess: () => setArchiveEventId(null) })}>{t('savings:goal.archive')}</Button></>}>
          <Alert tone="warning">{t('savings:goal.confirmArchiveEvent')}</Alert>
        </Modal>
      )}

      {planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="flex flex-col gap-3"><h2 className="text-lg font-semibold text-ink">{title}</h2>{children}</section>
}
function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-baseline justify-between gap-4"><dt className="text-ink-muted">{label}</dt><dd className="font-medium text-ink">{value}</dd></div>
}
