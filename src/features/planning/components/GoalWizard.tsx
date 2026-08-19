import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Wallet } from 'lucide-react'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { currencyDecimals, formatMoney, normalizeAmountInput, toMinorUnits } from '@/features/finance/money'
import { useAccounts } from '@/features/finance/useFinance'
import { useProfile } from '@/features/profile/useProfile'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useSaveGoal, useReserveFunds, useGoals } from '../usePlanning'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'
import {
  FUNDING_MODES,
  GOAL_PRIORITIES,
  GOAL_TYPES,
} from '../model'
import type { SavingsGoalView } from '../model'
import { goalProjection } from '../domain/savingsProjectionEngine'
import { computeGoalProgress } from '../domain/goalProgress'

interface Props {
  open: boolean
  onClose: () => void
  /** Present when editing an existing goal. */
  goal?: SavingsGoalView | null
  /** Reserved total for an existing virtual goal (for the review progress). */
  reservedTotal?: string | null
  onCreated?: (goalId: string) => void
}

const STEPS = ['goal', 'funding', 'review'] as const

function opt(t: TFunction, prefix: string, values: readonly string[]) {
  return values.map((v) => ({ value: v, label: tk(t, `${prefix}.${v}`) }))
}

export function GoalWizard({ open, onClose, goal, reservedTotal, onCreated }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'debts', 'savings'])
  const accounts = useAccounts()
  const profile = useProfile()
  const base = profile.data?.base_currency ?? null
  // Premium 1.0 Gate 1b — the household's own reporting day, used for the
  // target-periods projection and the optional initial reservation's date.
  const today = useProfileToday()
  const save = useSaveGoal()
  const reserve = useReserveFunds()
  const goals = useGoals()
  const planLimitGate = usePlanLimitGate()
  const [step, setStep] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const [d, setD] = useState(() => ({
    goalType: (goal?.goal_type ?? 'other') as string,
    title: goal?.title ?? '',
    targetAmount: goal?.target_amount ?? '',
    currency: goal?.currency ?? base ?? 'RON',
    targetDate: goal?.target_date ?? '',
    priority: (goal?.priority ?? 'medium') as string,
    fundingMode: (goal?.funding_mode ?? 'dedicated_account') as string,
    linkedAccountId: goal?.linked_account_id ?? '',
    initialReserve: '',
    includeInSafeToSpend: goal?.include_in_safe_to_spend ?? true,
    emergencyMonths: goal?.emergency_months?.toString() ?? '',
  }))
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((s) => ({ ...s, [k]: v }))

  /**
   * Premium 1.0 Gate 9b-e-d-b (finding F-9b-e-3) — an emergency fund must be
   * denominated in the household base currency, because the panel's essential
   * spending is measured in that currency and nothing here converts between
   * the two. The database enforces it with a trigger; this mirrors the trigger
   * exactly rather than letting the user type a value only to be rejected on
   * save.
   *
   * The mirroring includes the exception. The trigger refuses only a NEW
   * mismatch: a goal that ALREADY predates this rule stays editable in every
   * other respect and is never converted or rewritten. So an existing
   * mismatched goal keeps its own currency here, read-only, with the
   * incompatibility stated plainly — the one thing the user cannot do is make
   * the mismatch worse.
   */
  const isEmergency = d.goalType === 'emergency_fund'
  const legacyMismatch = Boolean(
    goal && goal.goal_type === 'emergency_fund' && base && goal.currency !== base,
  )
  const currencyLocked = isEmergency && Boolean(base)

  const setGoalType = (value: string) => {
    setD((s) => ({
      ...s,
      goalType: value,
      // Switching TO an emergency fund adopts the base currency, so the field
      // is never left holding a value the database will refuse.
      currency: value === 'emergency_fund' && base && !legacyMismatch ? base : s.currency,
    }))
  }

  // Only active, asset accounts in the goal's currency can back or fund a goal.
  const eligible = (accounts.data ?? []).filter(
    (a) => !a.is_archived && !a.is_liability && a.currency === d.currency,
  )
  const linkedAccount = eligible.find((a) => a.id === d.linkedAccountId) ?? null
  const decimals = currencyDecimals(d.currency)
  const money = (v: string) => formatMoney(v, d.currency, i18n.language)

  // Live review projection.
  const review = useMemo(() => {
    if (d.targetAmount.trim() === '') return null
    const current =
      d.fundingMode === 'dedicated_account'
        ? (linkedAccount?.balance ?? '0')
        : d.initialReserve.trim()
          ? normalizeAmountInput(d.initialReserve)
          : reservedTotal ?? '0'
    const progress = computeGoalProgress({
      fundingMode: d.fundingMode as 'dedicated_account' | 'virtual_reserve',
      targetAmount: normalizeAmountInput(d.targetAmount),
      linkedAccountBalance: linkedAccount?.balance ?? '0',
      reservedTotal: current,
    })
    // Periods until the target date (monthly cadence) for a required contribution.
    let targetPeriods: number | null = null
    if (d.targetDate) {
      const [ty, tm] = d.targetDate.split('-').map(Number)
      const [ny, nm] = today.split('-').map(Number)
      targetPeriods = Math.max(1, (ty! - ny!) * 12 + (tm! - nm!))
    }
    const proj = goalProjection(
      {
        target: normalizeAmountInput(d.targetAmount),
        current: progress.current,
        contributionsPerYear: 12,
        currencyDecimals: decimals,
      },
      targetPeriods,
    )
    return { progress, required: proj.requiredPerPeriod, targetPeriods }
  }, [d, linkedAccount, reservedTotal, decimals, today])

  const submit = async () => {
    setError(null)
    if (d.title.trim() === '') return setError('savings:goal.err.titleRequired')
    if (toMinorUnits(normalizeAmountInput(d.targetAmount || '0')) <= 0n)
      return setError('savings:goal.err.targetRequired')
    if (d.fundingMode === 'dedicated_account' && !d.linkedAccountId)
      return setError('savings:goal.err.accountRequired')
    // Refuses a NEW mismatch only — exactly as the database trigger does.
    if (isEmergency && base && d.currency !== base && !legacyMismatch)
      return setError('savings:goal.err.emergencyCurrency')
    // Client-side optimization only (6A.3b) — only for a NEW goal; editing an
    // existing goal never hits the active-count limit. The database trigger
    // (6A.3a) remains the real authority, see the catch block below for the
    // server-rejection path (stale cache, another tab, real concurrency).
    if (!goal) {
      const activeCount = (goals.data ?? []).filter((g) => g.status === 'active').length
      if (!planLimitGate.checkActiveCount('goals', activeCount)) return
    }
    try {
      const goalId = await save.mutateAsync({
        goalId: goal?.id ?? null,
        householdId: '', // resolved server-side from account, goal or the base household
        title: d.title.trim(),
        goalType: d.goalType,
        currency: d.currency,
        targetAmount: normalizeAmountInput(d.targetAmount),
        fundingMode: d.fundingMode,
        priority: d.priority,
        targetDate: d.targetDate || null,
        linkedAccountId: d.fundingMode === 'dedicated_account' ? d.linkedAccountId : null,
        includeInSafeToSpend: d.includeInSafeToSpend,
        emergencyMonths:
          isEmergency && d.emergencyMonths.trim()
            ? Math.trunc(Number(d.emergencyMonths))
            : null,
        status: goal?.status ?? 'active',
        note: null,
      })
      // An initial virtual reservation (optional).
      if (
        !goal &&
        d.fundingMode === 'virtual_reserve' &&
        d.linkedAccountId &&
        d.initialReserve.trim() &&
        toMinorUnits(normalizeAmountInput(d.initialReserve)) > 0n
      ) {
        await reserve.mutateAsync({
          goalId,
          accountId: d.linkedAccountId,
          amount: normalizeAmountInput(d.initialReserve),
          occurredAt: today,
          note: null,
        })
      }
      onCreated?.(goalId)
      onClose()
    } catch (e) {
      if (planLimitGate.handleError(e)) return
      // Surfaced by save.isError.
    }
  }

  const pending = save.isPending || reserve.isPending

  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title={goal ? t('savings:goal.editTitle') : t('savings:goal.createTitle')}
      closeLabel={t('common:close')}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-sm text-ink-subtle">
            {t('money:wizard.stepOf', { current: step + 1, total: STEPS.length })}
          </span>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="secondary" onClick={() => setStep((s) => s - 1)} disabled={pending}>
                {t('money:wizard.back')}
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button onClick={() => setStep((s) => s + 1)}>{t('money:wizard.next')}</Button>
            ) : (
              <Button onClick={() => void submit()} loading={pending}>{t('common:save')}</Button>
            )}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || save.isError || reserve.isError) && (
          <Alert tone="danger">{error ? tk(t, error) : t('common:saveError')}</Alert>
        )}

        {STEPS[step] === 'goal' && (
          <div className="flex flex-col gap-4">
            <Select label={t('savings:goal.type')} options={opt(t, 'savings:goal.types', GOAL_TYPES)} value={d.goalType} onChange={(e) => setGoalType(e.target.value)} />
            <Input label={t('savings:goal.name')} value={d.title} onChange={(e) => set('title', e.target.value)} />
            <div className="grid grid-cols-2 gap-3">
              <Input label={t('savings:goal.target')} inputMode="decimal" value={d.targetAmount} onChange={(e) => set('targetAmount', e.target.value)} />
              <Input
                label={t('money:account.currency')}
                value={d.currency}
                onChange={(e) => set('currency', e.target.value.toUpperCase())}
                maxLength={3}
                readOnly={currencyLocked}
                hint={
                  currencyLocked
                    ? legacyMismatch
                      ? t('savings:goal.emergencyCurrencyLegacy', { baseCurrency: base })
                      : t('savings:goal.emergencyCurrencyHint', { baseCurrency: base })
                    : undefined
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input label={t('savings:goal.targetDate')} type="date" value={d.targetDate} onChange={(e) => set('targetDate', e.target.value)} />
              <Select label={t('savings:goal.priority')} options={opt(t, 'savings:goal.priorities', GOAL_PRIORITIES)} value={d.priority} onChange={(e) => set('priority', e.target.value)} />
            </div>
            {legacyMismatch && (
              <Alert tone="warning" title={t('savings:goal.emergencyCurrencyLegacyTitle')}>
                {t('savings:goal.emergencyCurrencyLegacyBody', {
                  goalCurrency: d.currency,
                  baseCurrency: base,
                })}
              </Alert>
            )}
            {isEmergency && (
              <Input label={t('savings:goal.emergencyMonths')} inputMode="numeric" value={d.emergencyMonths} onChange={(e) => set('emergencyMonths', e.target.value)} />
            )}
          </div>
        )}

        {STEPS[step] === 'funding' && (
          <div className="flex flex-col gap-4">
            <Select label={t('savings:goal.fundingMode')} options={opt(t, 'savings:goal.funding', FUNDING_MODES)} value={d.fundingMode} onChange={(e) => set('fundingMode', e.target.value)} />
            <Alert tone="info">
              {d.fundingMode === 'dedicated_account'
                ? t('savings:goal.dedicatedExplain')
                : t('savings:goal.virtualExplain')}
            </Alert>
            {eligible.length === 0 ? (
              <Alert tone="warning" title={t('savings:goal.noEligibleTitle')}>
                <p className="mb-2">{t('savings:goal.noEligibleBody', { currency: d.currency })}</p>
                <Button variant="secondary" leadingIcon={<Wallet className="h-4 w-4" aria-hidden="true" />} onClick={onClose}>
                  {t('savings:goal.addAccountCta')}
                </Button>
              </Alert>
            ) : (
              <>
                <Select
                  label={d.fundingMode === 'dedicated_account' ? t('savings:goal.dedicatedAccount') : t('savings:goal.reserveFromAccount')}
                  options={[{ value: '', label: t('savings:goal.chooseAccount') }, ...eligible.map((a) => ({ value: a.id, label: `${a.name} · ${money(a.balance)}` }))]}
                  value={d.linkedAccountId}
                  onChange={(e) => set('linkedAccountId', e.target.value)}
                />
                {d.fundingMode === 'virtual_reserve' && (
                  <Input label={t('savings:goal.initialReserve')} inputMode="decimal" hint={t('savings:goal.initialReserveHint')} value={d.initialReserve} onChange={(e) => set('initialReserve', e.target.value)} />
                )}
              </>
            )}
          </div>
        )}

        {STEPS[step] === 'review' && (
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-ink">{t('money:wizard.reviewTitle')}</h3>
            {review ? (
              <dl className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
                <Row label={t('savings:goal.progress')} value={money(review.progress.current)} />
                <Row label={t('savings:goal.remaining')} value={money(review.progress.remaining)} />
                {review.progress.percent !== null && (
                  <Row label={t('savings:goal.percent')} value={`${review.progress.percent}%`} />
                )}
                {review.required && review.targetPeriods && (
                  <Row label={t('savings:goal.recommendedContribution')} value={`${money(review.required)} · ${t('savings:goal.perMonth')}`} />
                )}
              </dl>
            ) : (
              <Alert tone="warning">{t('savings:goal.needTargetForReview')}</Alert>
            )}
            <p className="text-xs text-ink-subtle">{t('debts:contract.assumptionEstimate')}</p>
            <p className="text-xs text-ink-subtle">{t('money:calc.assumptionNotAdvice')}</p>
          </div>
        )}
      </div>
    </Modal>
    {planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  )
}
