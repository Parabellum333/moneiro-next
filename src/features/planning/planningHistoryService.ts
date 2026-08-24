import { bounded } from '@/features/reconciliation/queryScope'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import { getSupabaseClient } from '@/lib/supabase/client'
import type {
  DebtRatePeriodView,
  GoalAccountReserveTotalView,
  GoalReserveEventView,
  SavingsInterestEventView,
  SavingsInterestTotalView,
  SavingsRatePeriodView,
} from './model'
import type { DateCursor, EventCursor } from './planningHistory'
import { PLANNING_HISTORY_PAGE_LIMIT } from './planningHistory'

const DECIMAL = /^-?\d+(\.\d+)?$/

function money(value: unknown): value is string {
  return typeof value === 'string' && DECIMAL.test(value)
}

function rows(data: unknown): Record<string, unknown>[] {
  return Array.isArray(data) ? data as Record<string, unknown>[] : []
}

function assertAll<T>(data: unknown, guard: (value: Record<string, unknown>) => boolean, label: string): T[] {
  const result = rows(data)
  if (!result.every(guard)) throw new Error(`${label} contained a row of an unexpected shape`)
  return result as T[]
}

function rateRow(value: Record<string, unknown>, parent: 'debt_detail_id' | 'savings_detail_id') {
  return typeof value.id === 'string' && typeof value[parent] === 'string' &&
    typeof value.effective_from === 'string' && money(value.annual_rate) &&
    typeof value.source === 'string' && (value.note === null || typeof value.note === 'string')
}

export function dateCursorAfter(rows_: Array<{ effective_from: string; id: string }>): DateCursor | null {
  const last = rows_.at(-1)
  return last ? { date: last.effective_from, id: last.id } : null
}

export function reserveCursorAfter(rows_: GoalReserveEventView[]): EventCursor | null {
  const last = rows_.at(-1)
  return last ? { date: last.occurred_at, createdAt: last.created_at, id: last.id } : null
}

export function interestCursorAfter(rows_: SavingsInterestEventView[]): EventCursor | null {
  const last = rows_.at(-1)
  return last ? { date: last.event_date, createdAt: last.created_at, id: last.id } : null
}

export async function listDebtRatePeriodsPage(
  householdId: string,
  debtDetailId: string,
  cursor: DateCursor | null = null,
  limit = PLANNING_HISTORY_PAGE_LIMIT,
): Promise<BoundedList<DebtRatePeriodView>> {
  const { data, error } = await getSupabaseClient().rpc('list_debt_rate_periods_page', {
    p_household_id: householdId,
    p_debt_detail_id: debtDetailId,
    p_limit: limit,
    p_cursor_effective_from: cursor?.date ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
  if (error) throw error
  return bounded(assertAll<DebtRatePeriodView>(data, (r) => rateRow(r, 'debt_detail_id'), 'debt rate page'), limit)
}

export async function listGoalReserveEventsPage(
  householdId: string,
  goalId: string,
  cursor: EventCursor | null = null,
  limit = PLANNING_HISTORY_PAGE_LIMIT,
): Promise<BoundedList<GoalReserveEventView>> {
  const { data, error } = await getSupabaseClient().rpc('list_goal_reserve_events_page', {
    p_household_id: householdId,
    p_goal_id: goalId,
    p_limit: limit,
    p_cursor_occurred_at: cursor?.date ?? null,
    p_cursor_created_at: cursor?.createdAt ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
  if (error) throw error
  const valid = assertAll<GoalReserveEventView>(data, (r) =>
    typeof r.id === 'string' && typeof r.goal_id === 'string' && typeof r.account_id === 'string' &&
    typeof r.event_type === 'string' && money(r.amount) && typeof r.currency === 'string' &&
    typeof r.occurred_at === 'string' && (r.note === null || typeof r.note === 'string') &&
    typeof r.is_archived === 'boolean' && typeof r.created_at === 'string', 'reserve-event page')
  return bounded(valid, limit)
}

export async function listSavingsInterestEventsPage(
  householdId: string,
  savingsAccountId: string,
  cursor: EventCursor | null = null,
  limit = PLANNING_HISTORY_PAGE_LIMIT,
): Promise<BoundedList<SavingsInterestEventView>> {
  const { data, error } = await getSupabaseClient().rpc('list_savings_interest_events_page', {
    p_household_id: householdId,
    p_savings_account_id: savingsAccountId,
    p_limit: limit,
    p_cursor_event_date: cursor?.date ?? null,
    p_cursor_created_at: cursor?.createdAt ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
  if (error) throw error
  const valid = assertAll<SavingsInterestEventView>(data, (r) =>
    typeof r.id === 'string' && typeof r.savings_account_id === 'string' &&
    typeof r.event_date === 'string' && typeof r.currency === 'string' &&
    money(r.gross_amount) && money(r.withholding_amount) && money(r.fee_amount) && money(r.net_amount) &&
    (r.note === null || typeof r.note === 'string') && typeof r.is_archived === 'boolean' &&
    typeof r.created_at === 'string', 'interest-event page')
  return bounded(valid, limit)
}

export async function listSavingsRatePeriodsPage(
  householdId: string,
  savingsDetailId: string,
  cursor: DateCursor | null = null,
  limit = PLANNING_HISTORY_PAGE_LIMIT,
): Promise<BoundedList<SavingsRatePeriodView>> {
  const { data, error } = await getSupabaseClient().rpc('list_savings_rate_periods_page', {
    p_household_id: householdId,
    p_savings_detail_id: savingsDetailId,
    p_limit: limit,
    p_cursor_effective_from: cursor?.date ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
  if (error) throw error
  return bounded(assertAll<SavingsRatePeriodView>(data, (r) => rateRow(r, 'savings_detail_id'), 'savings rate page'), limit)
}

export async function summarizeSavingsInterest(householdId: string): Promise<SavingsInterestTotalView[]> {
  const { data, error } = await getSupabaseClient().rpc('summarize_savings_interest', {
    p_household_id: householdId,
  })
  if (error) throw error
  return assertAll<SavingsInterestTotalView>(data, (r) =>
    typeof r.savings_account_id === 'string' && typeof r.currency === 'string' &&
    money(r.gross_amount) && money(r.withholding_amount) && money(r.fee_amount) && money(r.net_amount) &&
    Number.isInteger(r.event_count), 'interest summary')
}

export async function summarizeGoalAccountReserves(householdId: string): Promise<GoalAccountReserveTotalView[]> {
  const { data, error } = await getSupabaseClient().rpc('summarize_goal_account_reserves', {
    p_household_id: householdId,
  })
  if (error) throw error
  return assertAll<GoalAccountReserveTotalView>(data, (r) =>
    typeof r.goal_id === 'string' && typeof r.account_id === 'string' &&
    typeof r.currency === 'string' && money(r.reserved), 'goal/account reserve summary')
}
