import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import { todayISO } from '@/lib/regions/timezones'
import {
  archiveRule,
  createRule,
  generateOccurrences,
  listOccurrences,
  listRules,
  markOccurrencePaid,
  markOccurrenceSkipped,
  restoreOccurrence,
  restoreRule,
  setRuleStatus,
  updateRule,
} from './recurringService'
import type { RecurringRuleInput } from './recurringService'
import { addDays } from './safeToSpend'
import {
  archivePeriod,
  budgetProgress,
  createPeriod,
  listPeriods,
  restorePeriod,
  upsertAllocation,
} from './budgetService'
import { archiveDebt, listDebts, upsertDebt } from './debtService'
import type { DebtInput } from './debtService'
import {
  archiveDebtPayment,
  recordCardCharge,
  recordDebtPayment,
  restoreDebtPayment,
} from './debtPaymentService'
import type { CardChargeInput, DebtPaymentInput } from './debtPaymentService'
import {
  addRatePeriod,
  saveDebtContract,
} from './contractService'
import type { ContractInput, RatePeriodInput } from './contractService'
import {
  addSavingsRatePeriod,
  archiveGoal,
  archiveInterest,
  archiveReserveEvent,
  listAccountReserved,
  listGoalReserved,
  listGoals,
  recordInterest,
  releaseFunds,
  reserveFunds,
  restoreGoal,
  restoreInterest,
  restoreReserveEvent,
  saveGoal,
  setCategoryEssential,
} from './goalsService'
import type {
  GoalInput,
  InterestInput,
  ReserveInput,
  SavingsRatePeriodInput,
} from './goalsService'
import type { RuleStatus } from './model'

function usePlanningInvalidate() {
  const queryClient = useQueryClient()
  return () => {
    for (const key of [
      'recurring-rules',
      'occurrences',
      'budget-periods',
      'budget-progress',
      'debts',
      'debt-payments',
      'rate-periods',
      'accounts',
      'transactions',
      'savings',
      'goals',
      'reserve-events',
      'account-reserved',
      'goal-reserved',
      'interest-events',
      'savings-rate-periods',
      'categories',
    ]) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }
}

// --- Recurring ---------------------------------------------------------------
export function useRecurringRules() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['recurring-rules', id],
    queryFn: () => listRules(id!),
    enabled: Boolean(id),
  })
}

export function useOccurrences() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['occurrences', id],
    queryFn: () => listOccurrences(id!),
    enabled: Boolean(id),
  })
}

/**
 * Deterministically generates occurrences for the interval the UI needs (no
 * cron, no auto-payments). Runs once per rule-set + horizon, then refreshes the
 * occurrence list. `today` defaults to `todayISO()` but callers that already
 * computed a timezone-aware "today" for the same flow (e.g. Safe-to-Spend)
 * should pass it explicitly, so both stay derived from the exact same value.
 * `enabled` lets a read-only surface keep this write-producing query idle;
 * authorization in the database remains the final authority.
 */
export function useEnsureHorizon(days = 62, today: string = todayISO(), enabled = true) {
  const household = useHousehold()
  const rules = useRecurringRules()
  const queryClient = useQueryClient()
  const active = (rules.data ?? []).filter((r) => r.status === 'active')
  const ids = active
    .map((r) => r.id)
    .sort()
    .join(',')
  const until = addDays(today, days)
  return useQuery({
    queryKey: ['ensure-horizon', household.data, ids, until],
    enabled: enabled && Boolean(household.data) && active.length > 0,
    staleTime: Infinity,
    queryFn: async () => {
      for (const rule of active) await generateOccurrences(rule.id, until)
      await queryClient.invalidateQueries({ queryKey: ['occurrences'] })
      return until
    },
  })
}

export function useCreateRule() {
  const household = useHousehold()
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: RecurringRuleInput) => createRule(household.data!, input),
    onSuccess: invalidate,
  })
}

export function useUpdateRule() {
  const household = useHousehold()
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: RecurringRuleInput }) =>
      updateRule(id, household.data!, input),
    onSuccess: invalidate,
  })
}

export function useSetRuleStatus() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: Exclude<RuleStatus, 'archived'> }) =>
      setRuleStatus(id, status),
    onSuccess: invalidate,
  })
}

export function useArchiveRule() {
  const invalidate = usePlanningInvalidate()
  return useMutation({ mutationFn: archiveRule, onSuccess: invalidate })
}

export function useRestoreRule() {
  const invalidate = usePlanningInvalidate()
  return useMutation({ mutationFn: restoreRule, onSuccess: invalidate })
}

export function useGenerateOccurrences() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: ({ ruleId, until }: { ruleId: string; until: string }) =>
      generateOccurrences(ruleId, until),
    onSuccess: invalidate,
  })
}

export function useMarkOccurrencePaid() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: ({
      occurrenceId,
      paidDate,
    }: {
      occurrenceId: string
      paidDate?: string | null
    }) => markOccurrencePaid(occurrenceId, paidDate ?? null),
    onSuccess: invalidate,
  })
}

export function useMarkOccurrenceSkipped() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (occurrenceId: string) => markOccurrenceSkipped(occurrenceId),
    onSuccess: invalidate,
  })
}

export function useRestoreOccurrence() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (occurrenceId: string) => restoreOccurrence(occurrenceId),
    onSuccess: invalidate,
  })
}

// --- Budgets -----------------------------------------------------------------
export function useBudgetPeriods() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['budget-periods', id],
    queryFn: () => listPeriods(id!),
    enabled: Boolean(id),
  })
}

export function useBudgetProgress(periodId: string | undefined) {
  return useQuery({
    queryKey: ['budget-progress', periodId],
    queryFn: () => budgetProgress(periodId!),
    enabled: Boolean(periodId),
  })
}

export function useCreatePeriod() {
  const household = useHousehold()
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: ({ month, baseCurrency }: { month: string; baseCurrency: string }) =>
      createPeriod(household.data!, month, baseCurrency),
    onSuccess: invalidate,
  })
}

export function useUpsertAllocation() {
  const household = useHousehold()
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: ({
      periodId,
      categoryId,
      amount,
    }: {
      periodId: string
      categoryId: string
      amount: string
    }) => upsertAllocation(household.data!, periodId, categoryId, amount),
    onSuccess: invalidate,
  })
}

export function useArchivePeriod() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (id: string) => archivePeriod(id),
    onSuccess: invalidate,
  })
}

export function useRestorePeriod() {
  const invalidate = usePlanningInvalidate()
  return useMutation({ mutationFn: restorePeriod, onSuccess: invalidate })
}

// --- Debts -------------------------------------------------------------------
export function useDebts() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['debts', id],
    queryFn: () => listDebts(id!),
    enabled: Boolean(id),
  })
}

export function useUpsertDebt() {
  const household = useHousehold()
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: DebtInput) => upsertDebt(household.data!, input),
    onSuccess: invalidate,
  })
}

export function useArchiveDebt() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (id: string) => archiveDebt(id),
    onSuccess: invalidate,
  })
}

// --- Debt payments (Etapa 3C.2) ---------------------------------------------
//
// Gate 10-b: the READ hook that used to sit here is gone. It loaded the whole
// household's payment history into one cache entry and every debt card sliced
// it in the browser. Reads live in `useDebtPayments.ts` now — one keyset page
// per debt, plus a database-computed summary — and they key off the same
// `'debt-payments'` prefix, so the invalidation below still reaches them.

export function useRecordDebtPayment() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: DebtPaymentInput) => recordDebtPayment(input),
    onSuccess: invalidate,
  })
}

export function useRecordCardCharge() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: CardChargeInput) => recordCardCharge(input),
    onSuccess: invalidate,
  })
}

/**
 * Gate 11-b — the mirror of `useArchiveDebtPayment`.
 *
 * Shares the `'debt-payments'` prefix, so the same invalidation that follows a
 * reversal follows a restore, and the paginated query resets to page 1 either
 * way rather than refetching stale cursors.
 */
export function useRestoreDebtPayment() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (paymentId: string) => restoreDebtPayment(paymentId),
    onSuccess: invalidate,
  })
}

export function useArchiveDebtPayment() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (paymentId: string) => archiveDebtPayment(paymentId),
    onSuccess: invalidate,
  })
}

// --- Debt contracts & rate history (Etapa 3C.3) -----------------------------
export function useSaveDebtContract() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: ContractInput) => saveDebtContract(input),
    onSuccess: invalidate,
  })
}

export function useAddRatePeriod() {
  const household = useHousehold()
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: RatePeriodInput) => addRatePeriod(household.data!, input),
    onSuccess: invalidate,
  })
}

// --- Savings goals, reserves & real interest (Etapa 3C.4) -------------------
export function useGoals() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['goals', id],
    queryFn: () => listGoals(id!),
    enabled: Boolean(id),
  })
}

export function useAccountReserved() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['account-reserved', id],
    queryFn: () => listAccountReserved(id!),
    enabled: Boolean(id),
  })
}

export function useGoalReserved() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['goal-reserved', id],
    queryFn: () => listGoalReserved(id!),
    enabled: Boolean(id),
  })
}

export function useSaveGoal() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: GoalInput) => saveGoal(input),
    onSuccess: invalidate,
  })
}

export function useArchiveGoal() {
  const invalidate = usePlanningInvalidate()
  return useMutation({ mutationFn: archiveGoal, onSuccess: invalidate })
}

export function useRestoreGoal() {
  const invalidate = usePlanningInvalidate()
  return useMutation({ mutationFn: restoreGoal, onSuccess: invalidate })
}

export function useReserveFunds() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: ReserveInput) => reserveFunds(input),
    onSuccess: invalidate,
  })
}

export function useReleaseFunds() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: ReserveInput) => releaseFunds(input),
    onSuccess: invalidate,
  })
}

export function useArchiveReserveEvent() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (eventId: string) => archiveReserveEvent(eventId),
    onSuccess: invalidate,
  })
}

export function useRestoreReserveEvent() {
  const invalidate = usePlanningInvalidate()
  return useMutation({ mutationFn: restoreReserveEvent, onSuccess: invalidate })
}

export function useRecordSavingsInterest() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: InterestInput) => recordInterest(input),
    onSuccess: invalidate,
  })
}

export function useArchiveSavingsInterest() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (eventId: string) => archiveInterest(eventId),
    onSuccess: invalidate,
  })
}

export function useRestoreSavingsInterest() {
  const invalidate = usePlanningInvalidate()
  return useMutation({ mutationFn: restoreInterest, onSuccess: invalidate })
}

export function useAddSavingsRatePeriod() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (input: SavingsRatePeriodInput) => addSavingsRatePeriod(input),
    onSuccess: invalidate,
  })
}

export function useSetCategoryEssential() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: ({ categoryId, essential }: { categoryId: string; essential: boolean }) =>
      setCategoryEssential(categoryId, essential),
    onSuccess: invalidate,
  })
}
