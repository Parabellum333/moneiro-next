import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import {
  createRule,
  generateOccurrences,
  listOccurrences,
  listRules,
  markOccurrencePaid,
  markOccurrenceSkipped,
  setRuleStatus,
  updateRule,
} from './recurringService'
import type { RecurringRuleInput } from './recurringService'
import {
  archivePeriod,
  budgetProgress,
  createPeriod,
  listPeriods,
  upsertAllocation,
} from './budgetService'
import { archiveDebt, listDebts, upsertDebt } from './debtService'
import type { DebtInput } from './debtService'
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
      'accounts',
      'transactions',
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
