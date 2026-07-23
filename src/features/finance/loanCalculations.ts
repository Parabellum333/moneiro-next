import { fromMinorUnits, toMinorUnits } from './money'
import { RATE_SCALE, divRoundHalfUp, percentToScaled, powFixed } from './calcMath'
import { estimatePayoff } from '@/features/planning/debtPayoff'

/**
 * Loan amortization estimates with exact decimal arithmetic (BigInt). These are
 * ESTIMATES with stated assumptions — never financial advice, and they never
 * change any real balance. For a 0% loan the payment is an exact even split.
 */

const MAX_TERM_MONTHS = 1200 // 100 years — a safety cap

export interface InstallmentInput {
  /** Loan principal as a positive decimal string. */
  principal: string
  /** Annual percentage rate as a decimal string, e.g. "7.5". */
  apr: string
  /** Number of monthly payments. */
  termMonths: number
}

export type InstallmentReason = 'ok' | 'invalid_input'

export interface InstallmentResult {
  /** Level monthly payment as a decimal string. */
  payment: string
  /** Total paid over the term. */
  totalPaid: string
  /** Total interest over the term. */
  totalInterest: string
  months: number
  reason: InstallmentReason
  assumptions: string[]
}

/** Estimates the level monthly payment (annuity) for a fixed-term loan. */
export function estimateInstallment(input: InstallmentInput): InstallmentResult {
  const assumptions = [
    'finance.calc.assumptionFixedRate',
    'finance.calc.assumptionNotAdvice',
  ]
  const principal4 = toMinorUnits(input.principal)
  const n = Math.min(Math.trunc(input.termMonths), MAX_TERM_MONTHS)

  if (principal4 <= 0n || n <= 0) {
    return {
      payment: '0.0000',
      totalPaid: '0.0000',
      totalInterest: '0.0000',
      months: 0,
      reason: 'invalid_input',
      assumptions,
    }
  }

  const aprScaled = percentToScaled(input.apr)
  let payment4: bigint

  if (aprScaled <= 0n) {
    // Exact even split; the final instalment absorbs any rounding remainder.
    payment4 = divRoundHalfUp(principal4, BigInt(n))
  } else {
    // Monthly rate r = apr / 1200 (as a RATE_SCALE fraction).
    const r = divRoundHalfUp(aprScaled, 1200n)
    const factor = powFixed(RATE_SCALE + r, n) // (1 + r)^n, RATE_SCALE
    const numerator = principal4 * r * factor
    const denominator = RATE_SCALE * (factor - RATE_SCALE)
    payment4 = divRoundHalfUp(numerator, denominator)
  }

  const totalPaid4 = payment4 * BigInt(n)
  const interest4 = totalPaid4 - principal4 > 0n ? totalPaid4 - principal4 : 0n

  return {
    payment: fromMinorUnits(payment4),
    totalPaid: fromMinorUnits(totalPaid4),
    totalInterest: fromMinorUnits(interest4),
    months: n,
    reason: 'ok',
    assumptions,
  }
}

/** Days in a given calendar month (1-12), leap-aware. */
function daysInMonth(year: number, month1: number): number {
  const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (month1 === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  return lengths[month1 - 1] ?? 31
}

/**
 * Adds a whole number of months to a YYYY-MM-DD date, clamping the day to the
 * target month's length (e.g. Jan 31 + 1 month -> Feb 28/29). Pure — no clock.
 */
export function addMonthsISO(iso: string, months: number): string {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number)
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const day = Math.min(d, daysInMonth(ny, nm))
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Estimated payoff (maturity) date from a start date and a term in months. */
export function estimateMaturityDate(
  startISO: string | null,
  termMonths: number | null,
): string | null {
  if (!startISO || !termMonths || termMonths <= 0) return null
  return addMonthsISO(startISO, Math.trunc(termMonths))
}

export interface ExtraPaymentEffect {
  /** Whether both the base and boosted plans clear the debt. */
  comparable: boolean
  baseMonths: number | null
  boostedMonths: number | null
  monthsSaved: number | null
  /** Interest saved (base - boosted) as a decimal string, or null. */
  interestSaved: string | null
}

/**
 * Estimates the effect of paying an extra fixed amount each month, versus the
 * base payment, by comparing two payoff simulations. Reuses the exact payoff
 * engine so both figures use identical assumptions.
 */
export function estimateExtraPaymentEffect(params: {
  owed: string
  apr: string
  monthlyPayment: string
  extra: string
}): ExtraPaymentEffect {
  const base = estimatePayoff({
    owed: params.owed,
    apr: params.apr,
    monthlyPayment: params.monthlyPayment,
  })
  const boostedPayment = fromMinorUnits(
    toMinorUnits(params.monthlyPayment) + toMinorUnits(params.extra),
  )
  const boosted = estimatePayoff({
    owed: params.owed,
    apr: params.apr,
    monthlyPayment: boostedPayment,
  })

  if (!base.paysOff || !boosted.paysOff || base.months === null || boosted.months === null) {
    return {
      comparable: false,
      baseMonths: base.months,
      boostedMonths: boosted.months,
      monthsSaved: null,
      interestSaved: null,
    }
  }

  const interestSaved4 =
    toMinorUnits(base.totalInterest) - toMinorUnits(boosted.totalInterest)
  return {
    comparable: true,
    baseMonths: base.months,
    boostedMonths: boosted.months,
    monthsSaved: base.months - boosted.months,
    interestSaved: fromMinorUnits(interestSaved4 > 0n ? interestSaved4 : 0n),
  }
}
