import { currencyDecimals, fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'
import type { DebtDetailView, DebtRatePeriodView } from '../model'
import { generateSchedule } from './amortizationEngine'
import type {
  AmortizationMethod,
  CalcMethod,
  DayCountBasis,
  Frequency,
  RatePeriod,
  ScheduleInput,
  ScheduleResult,
} from './amortizationEngine'

/**
 * Bridges the stored contract (debt_details + rate history + real balance) to
 * the pure amortization engine. It never invents missing values: if a required
 * field is absent it reports what to complete instead of guessing.
 */

export type ContractSchedule =
  | { ok: true; result: ScheduleResult }
  | { ok: false; missing: string[] }

/** Owed magnitude (positive) from a signed liability balance. */
export function owedFromBalance(balance: string): string {
  const b = toMinorUnits(balance)
  return b < 0n ? fromMinorUnits(-b) : '0.0000'
}

function ratePeriodsFor(
  debt: DebtDetailView,
  periods: DebtRatePeriodView[],
): RatePeriod[] {
  const own = periods
    .filter((p) => p.debt_detail_id === debt.id)
    .map((p) => ({ effectiveFrom: p.effective_from, annualRate: p.annual_rate }))
  if (own.length > 0) return own
  const from = debt.start_date ?? debt.first_payment_date ?? '2000-01-01'
  return [{ effectiveFrom: from, annualRate: debt.apr }]
}

function common(debt: DebtDetailView, account: AccountView, periods: DebtRatePeriodView[]) {
  return {
    ratePeriods: ratePeriodsFor(debt, periods),
    method: (debt.amortization_method ?? 'annuity') as AmortizationMethod,
    frequency: (debt.payment_frequency ?? 'monthly') as Frequency,
    calcMethod: (debt.interest_calculation_method ?? 'nominal_periodic') as CalcMethod,
    dayCountBasis: (debt.interest_basis ?? 'actual_365') as DayCountBasis,
    balloonAmount: debt.balloon_amount,
    interestOnlyInstallments: debt.interest_only_installments ?? 0,
    periodicFee: debt.periodic_fee,
    currencyDecimals: currencyDecimals(account.currency),
    manualPayment: debt.scheduled_payment,
  }
}

/** Original contract schedule: from the initial principal and original terms. */
export function contractualSchedule(
  debt: DebtDetailView,
  account: AccountView,
  periods: DebtRatePeriodView[],
  paidInstallments: number,
): ContractSchedule {
  const missing: string[] = []
  if (!debt.initial_principal) missing.push('originalPrincipal')
  if (!debt.original_term_installments) missing.push('term')
  const first = debt.first_payment_date ?? debt.next_payment_date
  if (!first) missing.push('firstPaymentDate')
  if (missing.length > 0) return { ok: false, missing }

  return {
    ok: true,
    result: generateSchedule({
      principal: debt.initial_principal!,
      installments: debt.original_term_installments!,
      startDate: debt.start_date ?? first!,
      firstPaymentDate: first!,
      paidInstallments,
      ...common(debt, account, periods),
    }),
  }
}

export type CurrentInput =
  | { ok: true; input: ScheduleInput }
  | { ok: false; missing: string[] }

/** The engine input for the "from today" estimate (also used by the simulator). */
export function currentScheduleInput(
  debt: DebtDetailView,
  account: AccountView,
  periods: DebtRatePeriodView[],
): CurrentInput {
  const owed = owedFromBalance(account.balance)
  const missing: string[] = []
  const first = debt.next_payment_date ?? debt.first_payment_date
  const remaining =
    debt.remaining_installments ?? debt.original_term_installments ?? null
  if (toMinorUnits(owed) <= 0n) missing.push('paidOff')
  if (!first) missing.push('nextPaymentDate')
  if (!remaining) missing.push('remainingInstallments')
  if (missing.length > 0) return { ok: false, missing }

  return {
    ok: true,
    input: {
      principal: owed,
      installments: remaining!,
      startDate: debt.last_payment_date ?? first!,
      firstPaymentDate: first!,
      paidInstallments: 0,
      ...common(debt, account, periods),
    },
  }
}

/** Estimate from today: current owed balance, remaining installments, next due. */
export function currentSchedule(
  debt: DebtDetailView,
  account: AccountView,
  periods: DebtRatePeriodView[],
): ContractSchedule {
  if (toMinorUnits(owedFromBalance(account.balance)) <= 0n) {
    return { ok: true, result: emptyResult() }
  }
  const input = currentScheduleInput(debt, account, periods)
  if (!input.ok) return { ok: false, missing: input.missing }
  return { ok: true, result: generateSchedule(input.input) }
}

function emptyResult(): ScheduleResult {
  return {
    rows: [],
    contractualPayment: '0.0000',
    totalPrincipal: '0.0000',
    totalInterest: '0.0000',
    totalFees: '0.0000',
    totalRepaid: '0.0000',
    payoffDate: null,
    installmentsRemaining: 0,
    paymentBelowInterest: false,
  }
}
