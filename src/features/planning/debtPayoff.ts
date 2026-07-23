import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'

/**
 * Debt payoff estimation with exact decimal arithmetic (BigInt minor units,
 * scale 4). No Number/parseFloat/IEEE-754 for money. These are ESTIMATES with
 * stated assumptions — not financial advice.
 */

export type DebtStrategy = 'minimum' | 'snowball' | 'avalanche'

export interface PayoffInput {
  /** Positive amount owed, as a decimal string (the account balance's magnitude). */
  owed: string
  /** Annual percentage rate as a decimal string, e.g. "19.99". */
  apr: string
  /** Fixed monthly payment, as a decimal string. */
  monthlyPayment: string
}

export type PayoffReason =
  | 'already_paid_off'
  | 'invalid_payment'
  | 'payment_below_interest'
  | 'ok'

export interface PayoffResult {
  paysOff: boolean
  /** Months to payoff when `paysOff`; null otherwise. */
  months: number | null
  /** Total interest paid over the plan, as a decimal string. */
  totalInterest: string
  reason: PayoffReason
  /** Human-facing assumption keys (i18n), never presented as advice. */
  assumptions: string[]
}

const RATE_SCALE = 1_000_000n // apr scaled to 6 decimals
// Monthly interest = balance * apr / (100 * 12); with apr scaled by 1e6 the
// divisor becomes 1200 * 1e6.
const INTEREST_DIVISOR = 1200n * RATE_SCALE
const MAX_MONTHS = 1200 // safety cap (100 years)

/** Parses an APR decimal string to integer scaled by 1e6 (6 decimals), exact. */
function aprToScaled(apr: string): bigint {
  const v = apr.trim().replace(',', '.')
  const neg = v.startsWith('-')
  const [intPart, fracRaw = ''] = v.replace('-', '').split('.')
  const frac = (fracRaw + '000000').slice(0, 6)
  const scaled = BigInt(intPart || '0') * RATE_SCALE + BigInt(frac || '0')
  return neg ? -scaled : scaled
}

/** Rounds half-up integer division for a non-negative numerator. */
function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator
}

export function estimatePayoff(input: PayoffInput): PayoffResult {
  const assumptions = ['planning.debt.assumptionFixedPayment', 'planning.debt.assumptionNotAdvice']

  let balance = toMinorUnits(input.owed)
  const payment = toMinorUnits(input.monthlyPayment)
  const aprScaled = aprToScaled(input.apr)

  if (balance <= 0n) {
    return {
      paysOff: true,
      months: 0,
      totalInterest: '0.0000',
      reason: 'already_paid_off',
      assumptions,
    }
  }
  if (payment <= 0n) {
    return {
      paysOff: false,
      months: null,
      totalInterest: '0.0000',
      reason: 'invalid_payment',
      assumptions,
    }
  }

  let totalInterest = 0n
  let months = 0

  while (balance > 0n && months < MAX_MONTHS) {
    const interest =
      aprScaled <= 0n ? 0n : divRoundHalfUp(balance * aprScaled, INTEREST_DIVISOR)

    // If the payment cannot cover the accruing interest, the debt never clears.
    if (payment <= interest) {
      return {
        paysOff: false,
        months: null,
        totalInterest: fromMinorUnits(totalInterest),
        reason: 'payment_below_interest',
        assumptions,
      }
    }

    totalInterest += interest
    balance = balance + interest - payment
    months += 1
  }

  if (balance > 0n) {
    // Hit the safety cap without clearing.
    return {
      paysOff: false,
      months: null,
      totalInterest: fromMinorUnits(totalInterest),
      reason: 'payment_below_interest',
      assumptions,
    }
  }

  return {
    paysOff: true,
    months,
    totalInterest: fromMinorUnits(totalInterest),
    reason: 'ok',
    assumptions,
  }
}

export interface OrderableDebt {
  id: string
  /** Amount owed (positive decimal string). */
  owed: string
  apr: string
}

/**
 * Deterministic payoff order for a strategy:
 *   snowball  → smallest balance first
 *   avalanche → highest APR first
 *   minimum   → stable by id
 * Ties break by id so the order is always stable.
 */
export function orderDebts<T extends OrderableDebt>(
  debts: T[],
  strategy: DebtStrategy,
): T[] {
  const byId = (a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  return [...debts].sort((a, b) => {
    if (strategy === 'snowball') {
      const d = toMinorUnits(a.owed) - toMinorUnits(b.owed)
      if (d !== 0n) return d < 0n ? -1 : 1
      return byId(a, b)
    }
    if (strategy === 'avalanche') {
      const d = aprToScaled(b.apr) - aprToScaled(a.apr)
      if (d !== 0n) return d < 0n ? -1 : 1
      return byId(a, b)
    }
    return byId(a, b)
  })
}
