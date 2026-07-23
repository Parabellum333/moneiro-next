import { fromMinorUnits, roundToDecimals, toMinorUnits } from '@/features/finance/money'
import { divRoundHalfUp, moneyTimesFraction, percentToScaled } from '@/features/finance/calcMath'

/**
 * Credit-card payoff simulator — pure and estimate-only. It never creates a
 * transaction or changes a balance; real interest/fees stay in the 3C.2 engine.
 * A card is NOT amortized like an instalment loan.
 */

export type CardPayoffReason = 'already_clear' | 'invalid_payment' | 'payment_below_cost' | 'ok'

export interface CardPayoffInput {
  owed: string
  apr: string
  monthlyPayment: string
  /** A real periodic fee, if the issuer charges one (never invented). */
  periodicFee: string | null
  currencyDecimals: number
}

export interface CardPayoffResult {
  paysOff: boolean
  months: number | null
  totalInterest: string
  totalFees: string
  totalPaid: string
  reason: CardPayoffReason
  assumptions: string[]
}

const MAX_MONTHS = 1200

/** Monthly interest fraction (RATE_SCALE) from an APR. */
function monthlyFraction(apr: string): bigint {
  return divRoundHalfUp(percentToScaled(apr), 100n * 12n)
}

export function simulateCardPayoff(input: CardPayoffInput): CardPayoffResult {
  const assumptions = [
    'planning.contract.assumptionEstimate',
    'finance.calc.assumptionNotAdvice',
  ]
  const round = (v4: bigint) => toMinorUnits(roundToDecimals(fromMinorUnits(v4), input.currencyDecimals))
  let balance = toMinorUnits(input.owed)
  const payment = toMinorUnits(input.monthlyPayment)
  const fee = input.periodicFee ? round(toMinorUnits(input.periodicFee)) : 0n
  const fraction = monthlyFraction(input.apr)

  if (balance <= 0n) {
    return { paysOff: true, months: 0, totalInterest: '0.0000', totalFees: '0.0000', totalPaid: '0.0000', reason: 'already_clear', assumptions }
  }
  if (payment <= 0n) {
    return { paysOff: false, months: null, totalInterest: '0.0000', totalFees: '0.0000', totalPaid: '0.0000', reason: 'invalid_payment', assumptions }
  }

  let totalInterest = 0n
  let totalFees = 0n
  let months = 0

  while (balance > 0n && months < MAX_MONTHS) {
    const interest = round(moneyTimesFraction(balance, fraction))
    // The payment must cover interest + the periodic fee to make progress.
    if (payment <= interest + fee) {
      return {
        paysOff: false,
        months: null,
        totalInterest: fromMinorUnits(totalInterest),
        totalFees: fromMinorUnits(totalFees),
        totalPaid: fromMinorUnits(totalInterest + totalFees),
        reason: 'payment_below_cost',
        assumptions,
      }
    }
    totalInterest += interest
    totalFees += fee
    // Fee is charged and paid; the rest of the payment reduces principal.
    balance = balance + interest + fee - payment
    months += 1
  }

  if (balance > 0n) {
    return { paysOff: false, months: null, totalInterest: fromMinorUnits(totalInterest), totalFees: fromMinorUnits(totalFees), totalPaid: fromMinorUnits(totalInterest + totalFees), reason: 'payment_below_cost', assumptions }
  }

  const owed4 = toMinorUnits(input.owed)
  return {
    paysOff: true,
    months,
    totalInterest: fromMinorUnits(totalInterest),
    totalFees: fromMinorUnits(totalFees),
    totalPaid: fromMinorUnits(owed4 + totalInterest + totalFees),
    reason: 'ok',
    assumptions,
  }
}

export interface HigherPaymentEffect {
  comparable: boolean
  baseMonths: number | null
  higherMonths: number | null
  monthsSaved: number | null
  interestSaved: string | null
}

/** Compares the payoff at the chosen payment versus a higher one. */
export function cardHigherPaymentEffect(
  input: CardPayoffInput,
  higherPayment: string,
): HigherPaymentEffect {
  const base = simulateCardPayoff(input)
  const higher = simulateCardPayoff({ ...input, monthlyPayment: higherPayment })
  if (!base.paysOff || !higher.paysOff || base.months === null || higher.months === null) {
    return { comparable: false, baseMonths: base.months, higherMonths: higher.months, monthsSaved: null, interestSaved: null }
  }
  const saved = toMinorUnits(base.totalInterest) - toMinorUnits(higher.totalInterest)
  return {
    comparable: true,
    baseMonths: base.months,
    higherMonths: higher.months,
    monthsSaved: base.months - higher.months,
    interestSaved: fromMinorUnits(saved > 0n ? saved : 0n),
  }
}
