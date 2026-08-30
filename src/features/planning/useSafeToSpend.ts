import { useQuery } from '@tanstack/react-query'
import { useProfile } from '@/features/profile/useProfile'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useAccounts, useHousehold } from '@/features/finance/useFinance'
import {
  useAccountReserved,
  useDebts,
  useEnsureHorizon,
  useOccurrences,
  useRecurringRules,
} from './usePlanning'
import { budgetReservesInRange } from './budgetService'
import {
  addDays,
  computeSafeToSpend,
  firstOfMonth,
  plannedContributionsFor,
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
  /**
   * Premium 1.0 Gate 8a — true when ANY of the queries this calculation
   * composes failed. Added so a consumer can render a real error state
   * instead of an indefinite skeleton (`isLoading` alone cannot distinguish
   * "still fetching" from "failed and will never arrive"), and so one failing
   * section never has to take a whole dashboard down with it. Purely
   * additive: no existing field changed meaning.
   */
  isError: boolean
  base: string | null
  today: string
  horizonEnd: string
  nextIncomeDueDate: string | null
  hasAccounts: boolean
  result: SafeToSpendResult | undefined
  upcomingBills: BillItem[]
  overdueCount: number
  /** A variable-rate debt instalment falls within the horizon (amount may change). */
  hasVariableRateDue: boolean
  /**
   * True only when every active recurring rule has already materialized the
   * shared 62-day occurrence horizon. Read-only consumers use this to fail
   * closed instead of silently presenting a partial result.
   */
  occurrenceHorizonReady?: boolean
  occurrenceHorizonError?: boolean
  /** Refetches every read that contributes to this composed result. */
  retry?: () => void
}

export interface SafeToSpendOptions {
  /**
   * Defaults to the established Today/Plans behavior. Read-only surfaces must
   * pass `false`; they can still consume a horizon prepared by an authoritative
   * financial screen, but never generate rows themselves.
   */
  generateOccurrences?: boolean
}

/**
 * Composes the safe-to-spend calculation: ensures the schedule horizon, reads
 * accounts, rules, occurrences and budget reserves, then runs the pure
 * `computeSafeToSpend`. Money stays as decimal strings throughout.
 */
export function useSafeToSpend({
  generateOccurrences = true,
}: SafeToSpendOptions = {}): SafeToSpend {
  const household = useHousehold()
  const profile = useProfile()
  // Premium 1.0 Gate 1b — `useProfileToday()` is the shared abstraction every
  // Planning/Today consumer reads (profiles.timezone first, browser zone
  // while the profile loads, UTC only as a last resort). Every other input
  // to this flow (the horizon, upcoming bills, budget-reserve range) derives
  // from this exact same value, never a fresh computation of its own.
  const today = useProfileToday()
  const accounts = useAccounts()
  const rules = useRecurringRules()
  const occurrences = useOccurrences()
  const debts = useDebts()
  const reserved = useAccountReserved()
  const occurrenceHorizon = useEnsureHorizon(62, today, generateOccurrences)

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

  // Scheduled debt instalments: a debt's next_payment_date + scheduled_payment,
  // in the debt account's currency (extra payments are not obligations).
  const accountById = new Map((accounts.data ?? []).map((a) => [a.id, a]))

  // Virtual goal reservations, mapped to their (base or foreign) account currency.
  const virtualReserves = (reserved.data ?? []).flatMap((r) => {
    const acc = r.account_id ? accountById.get(r.account_id) : undefined
    if (!acc || acc.is_archived) return []
    return [{ account_id: acc.id, currency: acc.currency, amount: r.reserved }]
  })

  const scheduledDebtPayments = (debts.data ?? []).flatMap((d) => {
    const acc = accountById.get(d.account_id)
    if (
      d.is_archived ||
      !d.next_payment_date ||
      !d.scheduled_payment ||
      !acc ||
      acc.is_archived
    ) {
      return []
    }
    return [
      {
        due_date: d.next_payment_date,
        amount: d.scheduled_payment,
        currency: acc.currency,
      },
    ]
  })
  const hasVariableRateDue = (debts.data ?? []).some((d) => {
    const acc = accountById.get(d.account_id)
    return (
      !d.is_archived &&
      d.interest_rate_type === 'variable' &&
      Boolean(d.next_payment_date) &&
      Boolean(d.scheduled_payment) &&
      Boolean(acc) &&
      !acc!.is_archived &&
      d.next_payment_date! <= horizonEnd
    )
  })

  const hasActiveRules = (rules.data ?? []).some((rule) => rule.status === 'active')

  const isError =
    household.isError ||
    profile.isError ||
    accounts.isError ||
    rules.isError ||
    occurrences.isError ||
    debts.isError ||
    reserves.isError ||
    reserved.isError ||
    (hasActiveRules && occurrenceHorizon.isError)

  const isLoading =
    !base ||
    accounts.isLoading ||
    rules.isLoading ||
    occurrences.isLoading ||
    debts.isLoading ||
    reserves.isLoading ||
    reserved.isLoading ||
    (generateOccurrences && hasActiveRules && occurrenceHorizon.isLoading)

  const result =
    !isLoading && base
      ? computeSafeToSpend({
          baseCurrency: base,
          today,
          accounts: (accounts.data ?? []).map((a) => ({
            id: a.id,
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
          scheduledDebtPayments,
          virtualReserves,
          plannedContributions: plannedContributionsFor(
            (rules.data ?? []).map((r) => ({
              id: r.id,
              kind: r.kind,
              amount: r.amount,
              currency: r.currency,
              include_in_safe_to_spend: r.include_in_safe_to_spend,
            })),
            openOccurrences.map((o) => ({
              rule_id: o.rule_id,
              due_date: o.due_date,
            })),
            horizonEnd,
          ),
        })
      : undefined

  const occurrenceHorizonReady =
    !hasActiveRules || occurrenceHorizon.data === addDays(today, 62)

  const retry = () => {
    void Promise.all([
      household.refetch(),
      profile.refetch(),
      accounts.refetch(),
      rules.refetch(),
      occurrences.refetch(),
      debts.refetch(),
      reserves.refetch(),
      reserved.refetch(),
      ...(generateOccurrences && hasActiveRules
        ? [occurrenceHorizon.refetch()]
        : []),
    ])
  }

  return {
    isLoading,
    isError,
    base,
    today,
    horizonEnd,
    nextIncomeDueDate,
    hasAccounts: (accounts.data ?? []).length > 0,
    result,
    upcomingBills,
    overdueCount: upcomingBills.filter((b) => b.status === 'overdue').length,
    hasVariableRateDue,
    occurrenceHorizonReady,
    occurrenceHorizonError: hasActiveRules && occurrenceHorizon.isError,
    retry,
  }
}
