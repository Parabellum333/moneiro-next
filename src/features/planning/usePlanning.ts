import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import { useProfile } from '@/features/profile/useProfile'
import { detectTimeZone } from '@/lib/regions/timezones'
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
import {
  addSavingsRatePeriod,
  archiveInterest,
  archiveReserveEvent,
  listAccountReserved,
  listGoalReserved,
  listGoals,
  listInterestEvents,
  listReserveEvents,
  listSavingsRatePeriods,
  recordInterest,
  releaseFunds,
  reserveFunds,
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

/** Reads a date's calendar-day parts in a given IANA zone — never via a
 * locale-formatted string (locale output isn't a guaranteed-stable shape),
 * always via `formatToParts` so year/month/day are read directly. */
function calendarDateInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/**
 * Today's calendar date (`YYYY-MM-DD`), timezone-aware.
 *
 * Premium 1.0 Gate 1 — this used to be `new Date().toISOString().slice(0,
 * 10)`, which is always the UTC calendar day, regardless of the user. Near
 * midnight in any zone west or east of UTC that silently disagreed with the
 * user's own day, and Today/Safe-to-Spend's period boundaries inherited the
 * same drift.
 *
 * `timeZone` should be the household's own `profiles.timezone` wherever
 * that's available — the Today/Safe-to-Spend flow passes it explicitly; it
 * is the deliberately stored "reporting day" for financial data, not
 * necessarily wherever the device physically is right now. Omitted (every
 * other existing call site, and any transient state before a profile has
 * loaded) falls back to the browser's own resolved zone (`detectTimeZone()`
 * — the same helper onboarding's own timezone field already defaults to),
 * still a real IANA zone, never a silent UTC guess. Only if resolving the
 * date in a zone genuinely fails (a corrupted/invalid stored IANA string)
 * does this fall back one step further: first to the browser zone, then to
 * UTC only as the last, purely technical resort.
 */
export function todayISO(timeZone?: string): string {
  const now = new Date()
  const zone = timeZone && timeZone.trim() ? timeZone : detectTimeZone()
  try {
    return calendarDateInZone(now, zone)
  } catch {
    try {
      return calendarDateInZone(now, detectTimeZone())
    } catch {
      return now.toISOString().slice(0, 10)
    }
  }
}

/**
 * The single "today" (`YYYY-MM-DD`) every Planning/Today consumer should
 * read — Premium 1.0 Gate 1b. Composes `useProfile()` with `todayISO()` so
 * every call site shares the exact same profile-timezone-first, browser-
 * zone-fallback, UTC-last-resort rule, instead of each hand-rolling
 * `todayISO(profile.data?.timezone ?? undefined)` itself. Recomputed on
 * every render, same as `todayISO()` itself — never memoized across
 * renders, so a component that stays mounted across a real calendar-day
 * rollover still picks up the new day the next time anything causes it to
 * re-render (the pre-existing, documented limitation is only that nothing
 * *forces* that re-render purely because midnight passed — see
 * `docs/safe-to-spend.md`, unchanged by this gate).
 */
export function useProfileToday(): string {
  const profile = useProfile()
  return todayISO(profile.data?.timezone ?? undefined)
}

/**
 * Deterministically generates occurrences for the interval the UI needs (no
 * cron, no auto-payments). Runs once per rule-set + horizon, then refreshes the
 * occurrence list. `today` defaults to `todayISO()` but callers that already
 * computed a timezone-aware "today" for the same flow (e.g. Safe-to-Spend)
 * should pass it explicitly, so both stay derived from the exact same value.
 */
export function useEnsureHorizon(days = 62, today: string = todayISO()) {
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

export function useReserveEvents() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['reserve-events', id],
    queryFn: () => listReserveEvents(id!),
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

export function useSavingsInterestEvents() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['interest-events', id],
    queryFn: () => listInterestEvents(id!),
    enabled: Boolean(id),
  })
}

export function useSavingsRatePeriods() {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['savings-rate-periods', id],
    queryFn: () => listSavingsRatePeriods(id!),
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
