import { getSupabaseClient } from '@/lib/supabase/client'
import type { BudgetAllocationRow } from '@/lib/supabase/database.types'
import type { BudgetPeriodView, BudgetProgressView } from './model'

function asAllocationWrite(row: Record<string, unknown>): BudgetAllocationRow {
  return row as unknown as BudgetAllocationRow
}

/** Normalizes any date within a month to its first day (YYYY-MM-01). */
export function firstOfMonth(dateOrMonth: string): string {
  return `${dateOrMonth.slice(0, 7)}-01`
}

export async function listPeriods(
  householdId: string,
): Promise<BudgetPeriodView[]> {
  const { data, error } = await getSupabaseClient()
    .from('budget_periods')
    .select('id, household_id, month, currency, status')
    .eq('household_id', householdId)
    .order('month', { ascending: false })
    .order('updated_at', { ascending: false })
    .returns<BudgetPeriodView[]>()
  if (error) throw error
  return data ?? []
}

/** Creates the active budget for a household + month in the base currency. */
export async function createPeriod(
  householdId: string,
  month: string,
  baseCurrency: string,
): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('budget_periods')
    .insert({
      household_id: householdId,
      month: firstOfMonth(month),
      currency: baseCurrency,
      status: 'active',
    })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

/** Sets a category's planned amount for a period (one allocation per category). */
export async function upsertAllocation(
  householdId: string,
  periodId: string,
  categoryId: string,
  amount: string,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('budget_allocations')
    .upsert(
      asAllocationWrite({
        household_id: householdId,
        period_id: periodId,
        category_id: categoryId,
        amount,
      }),
      { onConflict: 'period_id,category_id' },
    )
  if (error) throw error
}

export async function archivePeriod(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_budget_period', {
    p_period_id: id,
  })
  if (error) throw error
}

export async function restorePeriod(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_budget_period', {
    p_period_id: id,
  })
  if (error) throw error
}

export interface BudgetReserveRow {
  category_id: string
  month: string
  planned: string
  spent_cleared: string
  spent_pending: string
}

/** Budget reserves (planned/spent) for the ACTIVE periods within a month range,
 *  used by the safe-to-spend calculation. Money arrives as exact strings. */
export async function budgetReservesInRange(
  householdId: string,
  startMonth: string,
  endMonth: string,
): Promise<BudgetReserveRow[]> {
  const supabase = getSupabaseClient()
  const { data: periods, error: pErr } = await supabase
    .from('budget_periods')
    .select('id')
    .eq('household_id', householdId)
    .eq('status', 'active')
    .gte('month', startMonth)
    .lte('month', endMonth)
    .returns<{ id: string }[]>()
  if (pErr) throw pErr
  const ids = (periods ?? []).map((p) => p.id)
  if (ids.length === 0) return []

  const { data, error } = await supabase
    .from('budget_progress')
    .select('category_id, month, planned, spent_cleared, spent_pending')
    .in('period_id', ids)
    .returns<BudgetReserveRow[]>()
  if (error) throw error
  return data ?? []
}

/** Budget progress for a period: planned / spent (cleared & pending) / remaining,
 *  plus a count of transactions that could not be converted to the base currency. */
export async function budgetProgress(
  periodId: string,
): Promise<BudgetProgressView[]> {
  const { data, error } = await getSupabaseClient()
    .from('budget_progress')
    .select(
      'allocation_id, period_id, category_id, month, currency, planned, spent_cleared, spent_pending, remaining, unconverted_count',
    )
    .eq('period_id', periodId)
    .returns<BudgetProgressView[]>()
  if (error) throw error
  return data ?? []
}
