import { getSupabaseClient } from '@/lib/supabase/client'
import type { HouseholdEntitlementsRow } from '@/lib/supabase/database.types'

/**
 * Etapa 6A.3b — the single typed client-side shape for a household's
 * Free/Pro entitlements. Mirrors get_household_entitlements()'s own return
 * row (Etapa 6A.2/6A.3a) exactly — camelCase field names only, no other
 * transform, and no locally re-derived plan/limit logic: the database
 * remains the only place the status-mapping matrix and the Free/Pro limits
 * are decided.
 */
export interface HouseholdEntitlements {
  plan: 'free' | 'pro'
  /** The underlying Lemon Squeezy status, or null when the household has no
   *  subscription row at all. Informational only (e.g. a past_due banner) —
   *  never branch UI logic on this instead of `plan`. */
  status: string | null
  /** Set only while `plan` is 'pro' via a cancellation grace period. */
  effectiveUntil: string | null
  accountsLimit: number | null
  budgetsLimit: number | null
  recurringRulesLimit: number | null
  goalsLimit: number | null
  statementImportsLimit: number | null
  receiptOcrLimit: number | null
}

function isPlan(value: string): value is HouseholdEntitlements['plan'] {
  return value === 'free' || value === 'pro'
}

function fromRow(row: HouseholdEntitlementsRow): HouseholdEntitlements {
  if (!isPlan(row.plan)) {
    // The database is the only source of truth for this value; an
    // unrecognized plan string means something is badly wrong upstream —
    // fail closed to 'free' rather than silently trusting an unknown value.
    return {
      plan: 'free',
      status: row.status,
      effectiveUntil: null,
      accountsLimit: row.accounts_limit,
      budgetsLimit: row.budgets_limit,
      recurringRulesLimit: row.recurring_rules_limit,
      goalsLimit: row.goals_limit,
      statementImportsLimit: row.statement_imports_limit,
      receiptOcrLimit: row.receipt_ocr_limit,
    }
  }
  return {
    plan: row.plan,
    status: row.status,
    effectiveUntil: row.effective_until,
    accountsLimit: row.accounts_limit,
    budgetsLimit: row.budgets_limit,
    recurringRulesLimit: row.recurring_rules_limit,
    goalsLimit: row.goals_limit,
    statementImportsLimit: row.statement_imports_limit,
    receiptOcrLimit: row.receipt_ocr_limit,
  }
}

/**
 * Reads the calling user's household's entitlements through the one
 * sanctioned RPC (get_household_entitlements — SECURITY DEFINER, its own
 * server-side membership check). Never reads billing_customers/subscriptions
 * directly (RLS denies the client entirely, by design), never exposes a
 * Lemon Squeezy customer/subscription id, and never computes the plan itself.
 */
export async function getHouseholdEntitlements(
  householdId: string,
): Promise<HouseholdEntitlements> {
  const { data, error } = await getSupabaseClient().rpc('get_household_entitlements', {
    p_household_id: householdId,
  })
  if (error) throw error
  const row = data?.[0]
  if (!row) throw new Error('get_household_entitlements returned no row')
  return fromRow(row)
}
