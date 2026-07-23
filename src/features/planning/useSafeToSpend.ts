import { useQuery } from '@tanstack/react-query'
import { useProfile } from '@/features/profile/useProfile'
import { useAccounts, useHousehold } from '@/features/finance/useFinance'
import {
  todayISO,
  useEnsureHorizon,
  useOccurrences,
  useRecurringRules,
} from './usePlanning'
import { budgetReservesInRange } from './budgetService'
import {
  addDays,
  computeSafeToSpend,
  firstOfMonth,
} from './safeToSpend'
import type { SafeToSpendResult } from './safeToSpend'
import { effectiveOccurrenceStatus } from './model'
import type { OccurrenceStatus } from './model'

export interface BillItem {
  occurrenceId: string
  ruleId: string
  dueDate: string
  status: OccurrenceStatus
  categoryId: string | null
  amount: string
  currency: string
  merchant: string | null
}

export interface SafeToSpend {
  isLoading: boolean
  base: string | null
  today: string
  horizonEnd: string
  nextIncomeDueDate: string | null
  hasAccounts: boolean
  result: SafeToSpendResult | undefined
  upcomingBills: BillItem[]
  overdueCount: number
}

/**
 * Composes the safe-to-spend calculation: ensures the schedule horizon, reads
 * accounts, rules, occurrences and budget reserves, then runs the pure
 * `computeSafeToSpend`. Money stays as decimal strings throughout.
 */
export function useSafeToSpend(): SafeToSpend {
  const today = todayISO()
  const household = useHousehold()
  const profile = useProfile()
  const accounts = useAccounts()
  const rules = useRecurringRules()
  const occurrences = useOccurrences()
  useEnsureHorizon(62)

  const base = profile.data?.base_currency ?? null

  const ruleById = new Map((rules.data ?? []).map((r) => [r.id, r]))
  const openOccurrences = (occurrences.data ?? []).filter(
    (o) =>
      o.transaction_id == null &&
      (o.status === 'planned' || o.status === 'overdue'),
  )

  const incomeDates = openOccurrences
    .filter(
      (o) => ruleById.get(o.rule_id)?.kind === 'income' && o.due_date >= today,
    )
    .map((o) => o.due_date)
    .sort()
  const nextIncomeDueDate = incomeDates[0] ?? null
  const horizonEnd = nextIncomeDueDate ?? addDays(today, 30)

  const upcomingBills: BillItem[] = openOccurrences
    .flatMap((o) => {
      const rule = ruleById.get(o.rule_id)
      if (!rule || rule.kind !== 'expense' || o.due_date > horizonEnd) return []
      return [
        {
          occurrenceId: o.id,
          ruleId: rule.id,
          dueDate: o.due_date,
          status: effectiveOccurrenceStatus(o, today),
          categoryId: rule.category_id,
          amount: rule.amount,
          currency: rule.currency,
          merchant: rule.merchant,
        },
      ]
    })
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))

  const startMonth = firstOfMonth(today)
  const endMonth = firstOfMonth(horizonEnd)
  const reserves = useQuery({
    queryKey: ['budget-reserves', household.data, startMonth, endMonth],
    queryFn: () => budgetReservesInRange(household.data!, startMonth, endMonth),
    enabled: Boolean(household.data && base),
  })

  const isLoading =
    !base ||
    accounts.isLoading ||
    rules.isLoading ||
    occurrences.isLoading ||
    reserves.isLoading

  const result =
    !isLoading && base
      ? computeSafeToSpend({
          baseCurrency: base,
          today,
          accounts: (accounts.data ?? []).map((a) => ({
            currency: a.currency,
            balance: a.balance,
            is_liability: a.is_liability,
            is_archived: a.is_archived,
            available_for_spending: a.available_for_spending,
          })),
          nextIncomeDueDate,
          budgetReserves: reserves.data ?? [],
          recurringBills: upcomingBills.map((b) => ({
            category_id: b.categoryId,
            due_date: b.dueDate,
            amount: b.amount,
            currency: b.currency,
          })),
        })
      : undefined

  return {
    isLoading,
    base,
    today,
    horizonEnd,
    nextIncomeDueDate,
    hasAccounts: (accounts.data ?? []).length > 0,
    result,
    upcomingBills,
    overdueCount: upcomingBills.filter((b) => b.status === 'overdue').length,
  }
}
