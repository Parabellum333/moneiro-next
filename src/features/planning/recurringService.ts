import { getSupabaseClient } from '@/lib/supabase/client'
import type { RecurringRuleInsert } from '@/lib/supabase/database.types'
import type {
  Frequency,
  OccurrenceView,
  RecurringKind,
  RecurringRuleView,
} from './model'

// Money fields are decimal strings; PostgREST accepts strings for numeric.
function asRuleWrite(row: Record<string, unknown>): RecurringRuleInsert {
  return row as unknown as RecurringRuleInsert
}

const RULE_SELECT =
  'id, household_id, kind, account_id, category_id, amount::text, currency, ' +
  'to_account_id, to_amount::text, to_currency, merchant, description, ' +
  'frequency, start_date, end_date, next_due_date, status, goal_id, ' +
  'include_in_safe_to_spend, archived_from_status'

export interface RecurringRuleInput {
  kind: RecurringKind
  accountId: string
  categoryId: string | null
  amount: string
  currency: string
  toAccountId: string | null
  toAmount: string | null
  toCurrency: string | null
  merchant: string | null
  description: string | null
  frequency: Frequency
  startDate: string
  endDate: string | null
  /** Optional goal link (contribution plan) + safe-to-spend inclusion. */
  goalId?: string | null
  includeInSafeToSpend?: boolean
}

function toRow(householdId: string, input: RecurringRuleInput) {
  return {
    household_id: householdId,
    kind: input.kind,
    account_id: input.accountId,
    category_id: input.categoryId,
    amount: input.amount,
    currency: input.currency,
    to_account_id: input.toAccountId,
    to_amount: input.toAmount,
    to_currency: input.toCurrency,
    merchant: input.merchant,
    description: input.description,
    frequency: input.frequency,
    start_date: input.startDate,
    end_date: input.endDate,
    goal_id: input.goalId ?? null,
    include_in_safe_to_spend: input.includeInSafeToSpend ?? false,
    // The next due date starts at the first scheduled date; the DB updates it
    // as occurrences are generated.
    next_due_date: input.startDate,
  }
}

export async function listRules(householdId: string): Promise<RecurringRuleView[]> {
  const { data, error } = await getSupabaseClient()
    .from('recurring_rules')
    .select(RULE_SELECT)
    .eq('household_id', householdId)
    .order('next_due_date', { ascending: true })
    .returns<RecurringRuleView[]>()
  if (error) throw error
  return data ?? []
}

export async function createRule(
  householdId: string,
  input: RecurringRuleInput,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('recurring_rules')
    .insert(asRuleWrite(toRow(householdId, input)))
  if (error) throw error
}

export async function updateRule(
  id: string,
  householdId: string,
  input: RecurringRuleInput,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('recurring_rules')
    .update(asRuleWrite(toRow(householdId, input)))
    .eq('id', id)
  if (error) throw error
}

export async function setRuleStatus(
  id: string,
  status: 'active' | 'suspended',
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('recurring_rules')
    .update({ status })
    .eq('id', id)
  if (error) throw error
}

export async function archiveRule(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_recurring_rule', { p_rule_id: id })
  if (error) throw error
}

export async function restoreRule(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_recurring_rule', { p_rule_id: id })
  if (error) throw error
}

export async function generateOccurrences(
  ruleId: string,
  until: string,
): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('generate_occurrences', {
    p_rule: ruleId,
    p_until: until,
  })
  if (error) throw error
  return (data as number) ?? 0
}

export async function listOccurrences(
  householdId: string,
): Promise<OccurrenceView[]> {
  const { data, error } = await getSupabaseClient()
    .from('recurring_occurrences')
    .select('id, rule_id, due_date, status, transaction_id')
    .eq('household_id', householdId)
    .order('due_date', { ascending: true })
    .returns<OccurrenceView[]>()
  if (error) throw error
  return data ?? []
}

/** Marks an occurrence paid, atomically creating and linking a transaction. */
export async function markOccurrencePaid(
  occurrenceId: string,
  paidDate: string | null = null,
): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('mark_occurrence_paid', {
    p_occurrence: occurrenceId,
    ...(paidDate ? { p_paid_date: paidDate } : {}),
  })
  if (error) throw error
  return data as string
}

export async function markOccurrenceSkipped(occurrenceId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('mark_occurrence_skipped', {
    p_occurrence: occurrenceId,
  })
  if (error) throw error
}

/** Restores a skipped occurrence back to planned/overdue (concurrency-safe RPC). */
export async function restoreOccurrence(occurrenceId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_occurrence', {
    p_occurrence: occurrenceId,
  })
  if (error) throw error
}
