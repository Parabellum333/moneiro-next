import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import { useProfile } from '@/features/profile/useProfile'
import {
  createRule,
  generateOccurrences,
  listOccurrences,
  listRules,
  markOccurrencePaid,
  markOccurrenceSkipped,
  restoreOccurrence,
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
  upsertAllocation,
} from './budgetService'
import { archiveDebt, listDebts, upsertDebt } from './debtService'
import type { DebtInput } from './debtService'
import {
  archiveDebtPayment,
  listDebtPayments,
  recordCardCharge,
  recordDebtPayment,
} from './debtPaymentService'
import type { CardChargeInput, DebtPaymentInput } from './debtPaymentService'
import {
  addRatePeriod,
  listRatePeriods,
  saveDebtContract,
} from './contractService'
import type { ContractInput, RatePeriodInput } from './contractService'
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

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

/** The household base currency from the profile (null until loaded). */
export function useProfileBase(): string | null {
  const profile = useProfile()
  return profile.data?.base_currency ?? null
}

/**
 * Deterministically generates occurrences for the interval the UI needs (no
 * cron, no auto-payments). Runs once per rule-set + horizon, then refreshes the
 * occurrence list.
 */
export function useEnsureHorizon(days = 62) {
  const household = useHousehold()
  const rules = useRecurringRules()
  const queryClient = useQueryClient()
  const active = (rules.data ?? []).filter((r) => r.status === 'active')
  const ids = active
    .map((r) => r.id)
    .sort()
    .join(',')
  const until = addDays(todayISO(), days)
  return useQuery({
    queryKey: ['ensure-horizon', household.data, ids, until],
    enabled: Boolean(household.data) && active.length > 0,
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
    mutationFn: ({ id, status }: { id: string; status: RuleStatus }) =>
      setRuleStatus(id, status),
    onSuccess: invalidate,
  })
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
export function useDebtPayments() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['debt-payments', id],
    queryFn: () => listDebtPayments(id!),
    enabled: Boolean(id),
  })
}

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

export function useArchiveDebtPayment() {
  const invalidate = usePlanningInvalidate()
  return useMutation({
    mutationFn: (paymentId: string) => archiveDebtPayment(paymentId),
    onSuccess: invalidate,
  })
}

// --- Debt contracts & rate history (Etapa 3C.3) -----------------------------
export function useRatePeriods() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['rate-periods', id],
    queryFn: () => listRatePeriods(id!),
    enabled: Boolean(id),
  })
}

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
