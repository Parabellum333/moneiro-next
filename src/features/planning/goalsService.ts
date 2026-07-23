import { getSupabaseClient } from '@/lib/supabase/client'
import type { SavingsRatePeriodInsert } from '@/lib/supabase/database.types'
import type {
  GoalReserveEventView,
  ReservedTotalView,
  SavingsGoalView,
  SavingsInterestEventView,
  SavingsRatePeriodView,
} from './model'

/**
 * Data access for savings goals, virtual reserves, real interest and savings
 * rate history. Every money-moving write goes through an atomic, retry-safe RPC
 * (never a direct table write); reads use the RLS-protected tables/views. Money
 * crosses as decimal strings; nothing here computes money in JS.
 */

const GOAL_SELECT =
  'id, household_id, title, goal_type, currency, target_amount::text, target_date, ' +
  'priority, funding_mode, linked_account_id, status, include_in_safe_to_spend, ' +
  'emergency_months, note'

export interface GoalInput {
  goalId: string | null
  householdId: string
  title: string
  goalType: string
  currency: string
  targetAmount: string
  fundingMode: string
  priority: string
  targetDate: string | null
  linkedAccountId: string | null
  includeInSafeToSpend: boolean
  emergencyMonths: number | null
  status: string
  note: string | null
}

/** Atomically creates/updates a goal (and marks a dedicated account not spendable). */
export async function saveGoal(input: GoalInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('save_savings_goal', {
    // p_goal_id is nullable (null = create) but the generated arg type is a bare
    // string; null is passed at runtime and the RPC branches on it.
    p_goal_id: input.goalId as unknown as string,
    p_title: input.title,
    p_goal_type: input.goalType,
    p_currency: input.currency,
    p_target_amount: input.targetAmount,
    p_funding_mode: input.fundingMode,
    p_priority: input.priority,
    p_target_date: input.targetDate ?? undefined,
    p_linked_account_id: input.linkedAccountId ?? undefined,
    p_include_in_safe_to_spend: input.includeInSafeToSpend,
    p_emergency_months: input.emergencyMonths ?? undefined,
    p_status: input.status,
    p_note: input.note ?? undefined,
    p_household_id: input.householdId,
  })
  if (error) throw error
  return data as string
}

export async function listGoals(householdId: string): Promise<SavingsGoalView[]> {
  const { data, error } = await getSupabaseClient()
    .from('savings_goals')
    .select(GOAL_SELECT)
    .eq('household_id', householdId)
    .order('created_at', { ascending: true })
    .returns<SavingsGoalView[]>()
  if (error) throw error
  return data ?? []
}

const RESERVE_EVENT_SELECT =
  'id, goal_id, account_id, event_type, amount::text, currency, occurred_at, note, is_archived'

export async function listReserveEvents(householdId: string): Promise<GoalReserveEventView[]> {
  const { data, error } = await getSupabaseClient()
    .from('goal_reserve_events')
    .select(RESERVE_EVENT_SELECT)
    .eq('household_id', householdId)
    .eq('is_archived', false)
    .order('occurred_at', { ascending: false })
    .returns<GoalReserveEventView[]>()
  if (error) throw error
  return data ?? []
}

export async function listAccountReserved(householdId: string): Promise<ReservedTotalView[]> {
  const { data, error } = await getSupabaseClient()
    .from('account_reserved_totals')
    .select('account_id, reserved::text')
    .eq('household_id', householdId)
    .returns<ReservedTotalView[]>()
  if (error) throw error
  return data ?? []
}

export async function listGoalReserved(householdId: string): Promise<ReservedTotalView[]> {
  const { data, error } = await getSupabaseClient()
    .from('goal_reserved_totals')
    .select('goal_id, reserved::text')
    .eq('household_id', householdId)
    .returns<ReservedTotalView[]>()
  if (error) throw error
  return data ?? []
}

export interface ReserveInput {
  goalId: string
  accountId: string
  amount: string
  occurredAt: string
  note: string | null
}

/** Reserves funds for a goal (virtual). Idempotent via a fresh client request id. */
export async function reserveFunds(input: ReserveInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('reserve_goal_funds', {
    p_client_request_id: crypto.randomUUID(),
    p_goal_id: input.goalId,
    p_account_id: input.accountId,
    p_amount: input.amount,
    p_occurred_at: input.occurredAt,
    p_note: input.note ?? undefined,
  })
  if (error) throw error
  return data as string
}

export async function releaseFunds(input: ReserveInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('release_goal_funds', {
    p_client_request_id: crypto.randomUUID(),
    p_goal_id: input.goalId,
    p_account_id: input.accountId,
    p_amount: input.amount,
    p_occurred_at: input.occurredAt,
    p_note: input.note ?? undefined,
  })
  if (error) throw error
  return data as string
}

export async function archiveReserveEvent(eventId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_goal_reserve_event', {
    p_event_id: eventId,
  })
  if (error) throw error
}

// --- Real savings interest ---------------------------------------------------

const INTEREST_SELECT =
  'id, savings_account_id, event_date, currency, gross_amount::text, ' +
  'withholding_amount::text, fee_amount::text, net_amount::text, note, is_archived, created_at'

export async function listInterestEvents(householdId: string): Promise<SavingsInterestEventView[]> {
  const { data, error } = await getSupabaseClient()
    .from('savings_interest_events')
    .select(INTEREST_SELECT)
    .eq('household_id', householdId)
    .order('event_date', { ascending: false })
    .returns<SavingsInterestEventView[]>()
  if (error) throw error
  return data ?? []
}

export interface InterestInput {
  savingsAccountId: string
  grossAmount: string
  withholdingAmount: string
  feeAmount: string
  eventDate: string
  note: string | null
}

/** Records real interest (gross income + withholding + fee expenses), atomically. */
export async function recordInterest(input: InterestInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('record_savings_interest', {
    p_client_request_id: crypto.randomUUID(),
    p_savings_account_id: input.savingsAccountId,
    p_gross_amount: input.grossAmount,
    p_withholding_amount: input.withholdingAmount,
    p_fee_amount: input.feeAmount,
    p_event_date: input.eventDate,
    p_note: input.note ?? undefined,
  })
  if (error) throw error
  return data as string
}

export async function archiveInterest(eventId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_savings_interest', {
    p_event_id: eventId,
  })
  if (error) throw error
}

// --- Savings rate history ----------------------------------------------------

const SAVINGS_RATE_SELECT =
  'id, savings_detail_id, effective_from, annual_rate::text, source, note'

export async function listSavingsRatePeriods(householdId: string): Promise<SavingsRatePeriodView[]> {
  const { data, error } = await getSupabaseClient()
    .from('savings_rate_periods')
    .select(SAVINGS_RATE_SELECT)
    .eq('household_id', householdId)
    .order('effective_from', { ascending: true })
    .returns<SavingsRatePeriodView[]>()
  if (error) throw error
  return data ?? []
}

export interface SavingsRatePeriodInput {
  householdId: string
  savingsDetailId: string
  effectiveFrom: string
  annualRate: string
  source: string
  note: string | null
}

export async function addSavingsRatePeriod(input: SavingsRatePeriodInput): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('savings_rate_periods')
    .insert({
      household_id: input.householdId,
      savings_detail_id: input.savingsDetailId,
      effective_from: input.effectiveFrom,
      annual_rate: input.annualRate,
      source: input.source,
      note: input.note,
    } as unknown as SavingsRatePeriodInsert)
  if (error) throw error
}

/** Marks a category essential/non-essential (used by the emergency-fund estimate). */
export async function setCategoryEssential(categoryId: string, essential: boolean): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('categories')
    .update({ is_essential: essential })
    .eq('id', categoryId)
  if (error) throw error
}
