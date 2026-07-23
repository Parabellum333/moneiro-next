import { getSupabaseClient } from '@/lib/supabase/client'
import type { DebtDetailInsert } from '@/lib/supabase/database.types'
import type { DebtDetailView, DebtStrategy } from './model'

function asDebtWrite(row: Record<string, unknown>): DebtDetailInsert {
  return row as unknown as DebtDetailInsert
}

// Every money/rate column is cast to text so values arrive as exact decimal
// strings (never floats).
const DEBT_SELECT =
  'id, household_id, account_id, product_kind, creditor, ' +
  'initial_principal::text, apr::text, interest_rate_type, min_payment::text, ' +
  'min_payment_mode, min_payment_percent::text, min_payment_floor::text, ' +
  'due_day, statement_day, start_date, strategy, term_months, maturity_date, ' +
  'scheduled_payment::text, payment_frequency, next_payment_date, ' +
  'rate_reset_date, credit_limit::text, annual_fee::text, grace_period_days, ' +
  'promo_apr::text, promo_end_date, allows_extra_payment, ' +
  'last_payment_date, interest_basis, first_payment_date, ' +
  'original_term_installments, remaining_installments, amortization_method, ' +
  'interest_calculation_method, interest_only_installments, ' +
  'balloon_amount::text, periodic_fee::text, prepayment_penalty_type, ' +
  'prepayment_penalty_value::text, contract_status, is_archived'

export interface DebtInput {
  accountId: string
  creditor: string | null
  initialPrincipal: string | null
  apr: string
  minPayment: string | null
  dueDay: number | null
  statementDay: number | null
  startDate: string | null
  strategy: DebtStrategy | null
}

/** All card/loan terms the wizard collects (money/rates are decimal strings). */
export interface DebtTermsInput {
  productKind: string | null
  creditor: string | null
  apr: string
  interestRateType: string | null
  initialPrincipal: string | null
  termMonths: number | null
  maturityDate: string | null
  scheduledPayment: string | null
  paymentFrequency: string | null
  nextPaymentDate: string | null
  minPayment: string | null
  minPaymentMode: string | null
  minPaymentPercent: string | null
  minPaymentFloor: string | null
  dueDay: number | null
  statementDay: number | null
  creditLimit: string | null
  annualFee: string | null
  gracePeriodDays: number | null
  promoApr: string | null
  promoEndDate: string | null
  rateResetDate: string | null
  allowsExtraPayment: boolean
  startDate: string | null
  strategy: DebtStrategy | null
}

/** Account core fields the debt wizard sets (currency/balance are create-only). */
export interface DebtAccountCore {
  name: string
  institution: string | null
  includeInNetWorth: boolean
}

/** null -> undefined so PostgREST omits the argument and the SQL default (null)
 *  applies. The RPC arg types are `T | undefined`, never null. */
function u<T>(v: T | null): T | undefined {
  return v ?? undefined
}

/** Maps the term inputs onto the RPC's p_* argument names. */
function debtRpcTerms(terms: DebtTermsInput) {
  return {
    p_product_kind: u(terms.productKind),
    p_creditor: u(terms.creditor),
    // apr is NOT NULL in the DB; default to '0' when the user leaves it blank.
    p_apr: terms.apr || '0',
    p_interest_rate_type: u(terms.interestRateType),
    p_initial_principal: u(terms.initialPrincipal),
    p_term_months: u(terms.termMonths),
    p_maturity_date: u(terms.maturityDate),
    p_scheduled_payment: u(terms.scheduledPayment),
    p_payment_frequency: u(terms.paymentFrequency),
    p_next_payment_date: u(terms.nextPaymentDate),
    p_min_payment: u(terms.minPayment),
    p_min_payment_mode: u(terms.minPaymentMode),
    p_min_payment_percent: u(terms.minPaymentPercent),
    p_min_payment_floor: u(terms.minPaymentFloor),
    p_due_day: u(terms.dueDay),
    p_statement_day: u(terms.statementDay),
    p_credit_limit: u(terms.creditLimit),
    p_annual_fee: u(terms.annualFee),
    p_grace_period_days: u(terms.gracePeriodDays),
    p_promo_apr: u(terms.promoApr),
    p_promo_end_date: u(terms.promoEndDate),
    p_rate_reset_date: u(terms.rateResetDate),
    p_allows_extra_payment: terms.allowsExtraPayment,
    p_start_date: u(terms.startDate),
    p_strategy: u(terms.strategy),
  }
}

export async function listDebts(householdId: string): Promise<DebtDetailView[]> {
  const { data, error } = await getSupabaseClient()
    .from('debt_details')
    .select(DEBT_SELECT)
    .eq('household_id', householdId)
    .returns<DebtDetailView[]>()
  if (error) throw error
  return data ?? []
}

/**
 * Atomically creates a liability account and its debt_details in one RPC. The
 * owed balance is entered as a positive magnitude; the DB stores the correct
 * negative sign. Returns the new account id.
 */
export async function createAccountWithDebt(
  householdId: string,
  core: DebtAccountCore & {
    type: 'card' | 'loan' | 'other'
    currency: string
    currentBalance: string
  },
  terms: DebtTermsInput,
): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('create_account_with_debt', {
    p_household_id: householdId,
    p_name: core.name,
    p_type: core.type,
    p_currency: core.currency,
    p_current_balance: core.currentBalance,
    p_institution: u(core.institution),
    p_include_in_net_worth: core.includeInNetWorth,
    ...debtRpcTerms(terms),
  })
  if (error) throw error
  return data as string
}

/** Atomically updates the account's editable fields and its debt terms. Never
 *  touches balance, currency, type or any transaction (history stays intact). */
export async function updateAccountWithDebt(
  accountId: string,
  core: DebtAccountCore,
  terms: DebtTermsInput,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('update_account_with_debt', {
    p_account_id: accountId,
    p_name: core.name,
    p_institution: u(core.institution),
    p_include_in_net_worth: core.includeInNetWorth,
    ...debtRpcTerms(terms),
  })
  if (error) throw error
}

/** Creates or updates the debt details for a liability account (1:1). Used by
 *  the lightweight "configure" flow on the Debts tab. */
export async function upsertDebt(
  householdId: string,
  input: DebtInput,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('debt_details')
    .upsert(
      asDebtWrite({
        household_id: householdId,
        account_id: input.accountId,
        creditor: input.creditor,
        initial_principal: input.initialPrincipal,
        apr: input.apr,
        min_payment: input.minPayment,
        due_day: input.dueDay,
        statement_day: input.statementDay,
        start_date: input.startDate,
        strategy: input.strategy,
      }),
      { onConflict: 'account_id' },
    )
  if (error) throw error
}

export async function archiveDebt(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('debt_details')
    .update({ is_archived: true })
    .eq('id', id)
  if (error) throw error
}
