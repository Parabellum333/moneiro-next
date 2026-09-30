import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, PiggyBank, Archive, RotateCcw } from 'lucide-react'
import {
  Alert,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Modal,
  Select,
  Skeleton,
} from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney, isPositiveAmount, normalizeAmountInput, sumAmounts } from '@/features/finance/money'
import { categoryLabel } from '@/features/finance/model'
import { useCategories, useHouseholdRole } from '@/features/finance/useFinance'
import { useProfile } from '@/features/profile/useProfile'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'
import {
  useArchivePeriod,
  useBudgetPeriods,
  useBudgetProgress,
  useCreatePeriod,
  useRestorePeriod,
  useUpsertAllocation,
} from '../usePlanning'

export function BudgetTab() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'planning'])
  const periods = useBudgetPeriods()
  const categories = useCategories()
  const profile = useProfile()
  const role = useHouseholdRole()
  // Keep write affordances absent until the role resolves. RLS remains the
  // authority, while this prevents a viewer from entering a mutation flow.
  const canWrite = role.data != null && role.data !== 'viewer'
  const base = profile.data?.base_currency ?? null
  const createPeriod = useCreatePeriod()
  const upsertAllocation = useUpsertAllocation()
  const archivePeriod = useArchivePeriod()
  const restorePeriod = useRestorePeriod()
  const planLimitGate = usePlanLimitGate()

  // Premium 1.0 Gate 1d — defaults to the household's current month, same
  // self-correcting-while-untouched treatment as useProfileTodayField, but
  // at month granularity: manual month navigation (the Input below) is a
  // deliberate choice that must never be overwritten once made.
  const todayMonth = useProfileToday().slice(0, 7)
  const [month, setMonthState] = useState(todayMonth)
  const monthTouched = useRef(false)
  useEffect(() => {
    if (monthTouched.current) return
    setMonthState(todayMonth)
  }, [todayMonth])
  const setMonth = (next: string): void => {
    monthTouched.current = true
    setMonthState(next)
  }
  const [allocOpen, setAllocOpen] = useState(false)
  const [allocCategory, setAllocCategory] = useState('')
  const [allocAmount, setAllocAmount] = useState('')
  const [allocError, setAllocError] = useState<string | null>(null)

  const monthFirst = `${month}-01`
  const activePeriod = (periods.data ?? []).find((p) => p.month === monthFirst && p.status === 'active')
  const archivedPeriod = (periods.data ?? []).find((p) => p.month === monthFirst && p.status === 'archived')
  const progress = useBudgetProgress(activePeriod?.id)

  const expenseCategories = (categories.data ?? []).filter((c) => c.kind === 'expense' && !c.is_archived)
  const rows = progress.data ?? []
  const catName = (id: string) => {
    const c = categories.data?.find((x) => x.id === id)
    return c ? categoryLabel(c, (k) => tk(t, k)) : id
  }
  const money = (amt: string) => formatMoney(amt, base ?? 'RON', i18n.language)

  const totals = {
    planned: sumAmounts(rows.map((r) => r.planned)),
    remaining: sumAmounts(rows.map((r) => r.remaining)),
  }

  const unconverted = rows.reduce((n, r) => n + r.unconverted_count, 0)

  const createNewPeriod = () => {
    if (!canWrite || !base) return
    // Client-side optimization only (6A.3b); the database trigger (6A.3a)
    // stays authoritative — see the mutate() onError below for the real
    // rejection path.
    const activeCount = (periods.data ?? []).filter((p) => p.status === 'active').length
    if (!planLimitGate.checkActiveCount('budgets', activeCount)) return
    createPeriod.mutate(
      { month: monthFirst, baseCurrency: base },
      { onError: (e) => planLimitGate.handleError(e) },
    )
  }

  const saveAllocation = () => {
    if (!canWrite) return
    const amt = normalizeAmountInput(allocAmount)
    if (!allocCategory) { setAllocError('money:validation.categoryRequired'); return }
    if (!(amt === '0' || isPositiveAmount(amt))) { setAllocError('money:validation.amountInvalid'); return }
    if (!activePeriod) return
    setAllocError(null)
    upsertAllocation.mutate(
      { periodId: activePeriod.id, categoryId: allocCategory, amount: amt },
      { onSuccess: () => { setAllocOpen(false); setAllocAmount(''); setAllocCategory('') } },
    )
  }

  const hasLoadError = periods.isError
    || categories.isError
    || profile.isError
    || role.isError
    || (Boolean(activePeriod) && progress.isError)
  const isLoading = periods.isLoading
    || periods.isPending
    || categories.isLoading
    || categories.isPending
    || profile.isLoading
    || profile.isPending
    || role.isLoading
    || role.isPending
    || (Boolean(activePeriod) && (progress.isLoading || progress.isPending))

  if (hasLoadError) {
    return (
      <ErrorState
        title={t('common:errorTitle')}
        onRetry={() => {
          void Promise.all([
            periods.refetch(),
            categories.refetch(),
            profile.refetch(),
            role.refetch(),
            ...(activePeriod ? [progress.refetch()] : []),
          ])
        }}
        retryLabel={t('common:retry')}
      >
        {t('common:loadError')}
      </ErrorState>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {(archivePeriod.isError || restorePeriod.isError) && (
        <Alert tone="danger">{t('common:saveError')}</Alert>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="w-full max-w-[12rem]">
          <Input label={t('planning:budget.month')} type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </div>
        {canWrite && activePeriod && (
          <div className="flex gap-2">
            <Button leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />} onClick={() => { setAllocCategory(''); setAllocAmount(''); setAllocError(null); setAllocOpen(true) }}>
              {t('planning:budget.addCategory')}
            </Button>
            <IconButton label={t('planning:budget.archivePeriod')} variant="surface" icon={<Archive className="h-5 w-5" />} onClick={() => archivePeriod.mutate(activePeriod.id)} />
          </div>
        )}
      </div>

      {isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : !activePeriod ? (
        <EmptyState icon={PiggyBank} title={t('planning:budget.noPeriod')} description={t('planning:budget.noPeriodBody')}
          actions={canWrite ? (archivedPeriod ? (
            <Button
              leadingIcon={<RotateCcw className="h-5 w-5" aria-hidden="true" />}
              loading={restorePeriod.isPending}
              onClick={() => restorePeriod.mutate(archivedPeriod.id, { onError: (e) => planLimitGate.handleError(e) })}
            >
              {t('money:account.restore')}
            </Button>
          ) : <Button loading={createPeriod.isPending} onClick={createNewPeriod}>{t('planning:budget.createPeriod')}</Button>) : undefined} />
      ) : (
        <>
          {unconverted > 0 && <Alert tone="warning">{t('planning:budget.unconvertedWarning', { count: unconverted })}</Alert>}

          {rows.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('planning:budget.noPeriodBody')}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {rows.map((r) => {
                const over = r.remaining.startsWith('-')
                const plannedNum = Number(r.planned)
                const spentNum = Number(r.spent_cleared) + Number(r.spent_pending)
                const pct = plannedNum > 0 ? Math.min(100, Math.round((spentNum / plannedNum) * 100)) : 0
                return (
                  <li key={r.allocation_id}>
                    <Card elevation="plain" className="flex flex-col gap-3 p-4">
                      <div className="flex items-center justify-between gap-3">
                        {canWrite ? (
                          <button type="button" className="truncate text-base font-medium text-ink hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                            onClick={() => { setAllocCategory(r.category_id); setAllocAmount(r.planned); setAllocError(null); setAllocOpen(true) }}>
                            {catName(r.category_id)}
                          </button>
                        ) : (
                          <span className="truncate text-base font-medium text-ink">{catName(r.category_id)}</span>
                        )}
                        <span className="text-sm text-ink-muted">{money(r.spent_cleared)} / {money(r.planned)}</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                        <div className={'h-full rounded-full ' + (over ? 'bg-danger' : 'bg-positive')} style={{ width: `${pct}%` }} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                        <span className="text-ink-muted">{t('planning:budget.spentPending')}: {money(r.spent_pending)}</span>
                        <span className={over ? 'font-medium text-danger' : 'text-ink-muted'}>
                          {over ? t('planning:budget.overBudget') : `${t('planning:budget.remaining')}: ${money(r.remaining)}`}
                        </span>
                      </div>
                    </Card>
                  </li>
                )
              })}
            </ul>
          )}

          <Card elevation="plain" className="flex flex-wrap items-center justify-between gap-3 p-4">
            <span className="text-sm text-ink-muted">{t('planning:budget.totalAllocated')}: <span className="font-semibold text-ink">{money(totals.planned)}</span></span>
            <span className="text-sm text-ink-muted">{t('planning:budget.totalRemaining')}: <span className={'font-semibold ' + (totals.remaining.startsWith('-') ? 'text-danger' : 'text-ink')}>{money(totals.remaining)}</span></span>
          </Card>
        </>
      )}

      {canWrite && <Modal open={allocOpen} onClose={() => setAllocOpen(false)} title={t('planning:budget.allocations')} closeLabel={t('common:close')}
        footer={<><Button variant="secondary" onClick={() => setAllocOpen(false)}>{t('common:cancel')}</Button><Button onClick={saveAllocation} loading={upsertAllocation.isPending}>{t('common:save')}</Button></>}>
        <div className="flex flex-col gap-4">
          {allocError && <Alert tone="danger">{tk(t, allocError)}</Alert>}
          <Select label={t('common:category')} placeholder={t('common:selectPlaceholder')}
            options={expenseCategories.map((c) => ({ value: c.id, label: categoryLabel(c, (k) => tk(t, k)) }))}
            value={allocCategory} onChange={(e) => setAllocCategory(e.target.value)} />
          <Input label={t('planning:budget.allocationAmount')} inputMode="decimal" value={allocAmount} onChange={(e) => setAllocAmount(e.target.value)} />
        </div>
      </Modal>}
      {canWrite && planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </div>
  )
}
