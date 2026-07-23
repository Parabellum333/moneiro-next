import { getSupabaseClient } from '@/lib/supabase/client'
import type { DebtRatePeriodInsert } from '@/lib/supabase/database.types'
import type { DebtRatePeriodView, RatePeriodSource } from './model'

const RATE_SELECT =
  'id, debt_detail_id, effective_from, annual_rate::text, source, note'

/** All contract fields the debt wizard collects. Money/rates are decimal strings. */
export interface ContractInput {
  accountId: string
  creditor: string | null
  originalPrincipal: string | null
  currentApr: string
  rateType: string | null
  interestCalculationMethod: string | null
  dayCountBasis: string | null
  amortizationMethod: string | null
  paymentFrequency: string | null
  originalTermInstallments: number | null
  remainingInstallments: number | null
  contractStartDate: string | null
  firstPaymentDate: string | null
  scheduledMaturityDate: string | null
  contractualPaymentAmount: string | null
  periodicFee: string | null
  interestOnlyInstallments: number | null
  balloonAmount: string | null
  prepaymentPenaltyType: string | null
  prepaymentPenaltyValue: string | null
  nextPaymentDate: string | null
  contractStatus: string
}

function u<T>(v: T | null): T | undefined {
  return v ?? undefined
}

/** Atomically saves the contract (debt_details) and its initial rate period. */
export async function saveDebtContract(input: ContractInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('save_debt_contract', {
    p_account_id: input.accountId,
    p_creditor: u(input.creditor),
    p_original_principal: u(input.originalPrincipal),
    p_current_apr: input.currentApr || '0',
    p_rate_type: u(input.rateType),
    p_interest_calculation_method: u(input.interestCalculationMethod),
    p_day_count_basis: u(input.dayCountBasis),
    p_amortization_method: u(input.amortizationMethod),
    p_payment_frequency: u(input.paymentFrequency),
    p_original_term_installments: u(input.originalTermInstallments),
    p_remaining_installments: u(input.remainingInstallments),
    p_contract_start_date: u(input.contractStartDate),
    p_first_payment_date: u(input.firstPaymentDate),
    p_scheduled_maturity_date: u(input.scheduledMaturityDate),
    p_contractual_payment_amount: u(input.contractualPaymentAmount),
    p_periodic_fee: u(input.periodicFee),
    p_interest_only_installments: u(input.interestOnlyInstallments),
    p_balloon_amount: u(input.balloonAmount),
    p_prepayment_penalty_type: u(input.prepaymentPenaltyType),
    p_prepayment_penalty_value: u(input.prepaymentPenaltyValue),
    p_next_payment_date: u(input.nextPaymentDate),
    p_contract_status: input.contractStatus,
  })
  if (error) throw error
  return data as string
}

export async function listRatePeriods(householdId: string): Promise<DebtRatePeriodView[]> {
  const { data, error } = await getSupabaseClient()
    .from('debt_rate_periods')
    .select(RATE_SELECT)
    .eq('household_id', householdId)
    .order('effective_from', { ascending: true })
    .returns<DebtRatePeriodView[]>()
  if (error) throw error
  return data ?? []
}

export interface RatePeriodInput {
  debtDetailId: string
  effectiveFrom: string
  annualRate: string
  source: RatePeriodSource
  note: string | null
}

/** Adds a new variable-rate period (lender notice). Historical periods are not
 *  rewritten; a duplicate effective_from is rejected by the DB. */
export async function addRatePeriod(
  householdId: string,
  input: RatePeriodInput,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('debt_rate_periods')
    .insert({
      household_id: householdId,
      debt_detail_id: input.debtDetailId,
      effective_from: input.effectiveFrom,
      annual_rate: input.annualRate,
      source: input.source,
      note: input.note,
    } as unknown as DebtRatePeriodInsert)
  if (error) throw error
}
