import { getSupabaseClient } from '@/lib/supabase/client'
import type { SavingsDetailView } from './model'

// Money/rate columns are cast to text so they arrive as exact decimal strings.
const SAVINGS_SELECT =
  'id, household_id, account_id, savings_kind, apy::text, compounding, ' +
  'start_date, maturity_date, goal_amount::text, goal_date, ' +
  'planned_contribution::text, contribution_frequency, notice_period_days, ' +
  'is_archived, product_type, rate_type, rate_kind, interest_method, ' +
  'interest_payout_frequency, term_months, auto_renewal, ' +
  'early_withdrawal_penalty_type, early_withdrawal_penalty_value::text, ' +
  'withholding_tax_rate::text, contract_status'

/** All savings terms the wizard collects (money/rates are decimal strings). */
export interface SavingsTermsInput {
  savingsKind: string
  apy: string
  compounding: string
  startDate: string | null
  maturityDate: string | null
  goalAmount: string | null
  goalDate: string | null
  plannedContribution: string | null
  contributionFrequency: string | null
  noticePeriodDays: number | null
}

/** Account core fields the savings wizard sets (currency/balance are create-only). */
export interface SavingsAccountCore {
  name: string
  institution: string | null
  includeInNetWorth: boolean
  availableForSpending: boolean
}

/** null -> undefined so PostgREST omits the arg and the SQL default (null) wins. */
function u<T>(v: T | null): T | undefined {
  return v ?? undefined
}

function savingsRpcTerms(terms: SavingsTermsInput) {
  return {
    p_savings_kind: terms.savingsKind,
    // apy is NOT NULL in the DB; default to '0' when the user leaves it blank.
    p_apy: terms.apy || '0',
    p_compounding: terms.compounding,
    p_start_date: u(terms.startDate),
    p_maturity_date: u(terms.maturityDate),
    p_goal_amount: u(terms.goalAmount),
    p_goal_date: u(terms.goalDate),
    p_planned_contribution: u(terms.plannedContribution),
    p_contribution_frequency: u(terms.contributionFrequency),
    p_notice_period_days: u(terms.noticePeriodDays),
  }
}

export async function listSavings(householdId: string): Promise<SavingsDetailView[]> {
  const { data, error } = await getSupabaseClient()
    .from('savings_details')
    .select(SAVINGS_SELECT)
    .eq('household_id', householdId)
    .returns<SavingsDetailView[]>()
  if (error) throw error
  return data ?? []
}

/** Atomically creates a savings asset account and its savings_details in one
 *  RPC. Returns the new account id. */
export async function createAccountWithSavings(
  householdId: string,
  core: SavingsAccountCore & { currency: string; currentBalance: string },
  terms: SavingsTermsInput,
): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc(
    'create_account_with_savings',
    {
      p_household_id: householdId,
      p_name: core.name,
      p_currency: core.currency,
      p_current_balance: core.currentBalance,
      p_institution: u(core.institution),
      p_include_in_net_worth: core.includeInNetWorth,
      p_available_for_spending: core.availableForSpending,
      ...savingsRpcTerms(terms),
    },
  )
  if (error) throw error
  return data as string
}

/** Atomically updates the account's editable fields and its savings terms. */
export async function updateAccountWithSavings(
  accountId: string,
  core: SavingsAccountCore,
  terms: SavingsTermsInput,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('update_account_with_savings', {
    p_account_id: accountId,
    p_name: core.name,
    p_institution: u(core.institution),
    p_include_in_net_worth: core.includeInNetWorth,
    p_available_for_spending: core.availableForSpending,
    ...savingsRpcTerms(terms),
  })
  if (error) throw error
}

export async function archiveSavings(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('savings_details')
    .update({ is_archived: true })
    .eq('id', id)
  if (error) throw error
}
