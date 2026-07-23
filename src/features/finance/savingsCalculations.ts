import { fromMinorUnits, toMinorUnits } from './money'
import { divCeil, divRoundHalfUp, moneyTimesFraction, percentToScaled } from './calcMath'
import type { CompoundingFrequency, ContributionFrequency } from './model'

/**
 * Savings forecast estimates with exact decimal arithmetic (BigInt). Estimates
 * only — they never enter a real balance until recorded as an income
 * transaction. Assumptions are surfaced to the user, never presented as advice.
 *
 * Model: the balance is simulated month by month. A planned contribution is
 * converted to a monthly amount and added at the start of each month. Interest
 * is credited at the compounding cadence using the nominal period rate
 * (apy * periodMonths / 12). Sub-monthly ("daily") compounding is approximated
 * as monthly.
 */

const MAX_MONTHS = 1200

/** Months between interest credits (0 = never credit). */
function periodMonths(compounding: CompoundingFrequency): number {
  switch (compounding) {
    case 'annually':
      return 12
    case 'quarterly':
      return 3
    case 'none':
      return 0
    // 'daily' and 'monthly' both credit every month (daily approximated).
    default:
      return 1
  }
}

/** Converts a per-frequency contribution into an equal monthly amount (scale 4). */
function monthlyContribution4(
  contribution: string | null,
  frequency: ContributionFrequency | null,
): bigint {
  if (!contribution) return 0n
  const c4 = toMinorUnits(contribution)
  switch (frequency) {
    case 'weekly':
      return divRoundHalfUp(c4 * 52n, 12n)
    case 'biweekly':
      return divRoundHalfUp(c4 * 26n, 12n)
    default:
      return c4 // 'monthly' or unspecified
  }
}

export interface SavingsForecastInput {
  /** Current balance as a decimal string. */
  principal: string
  /** Annual percentage yield as a decimal string, e.g. "4.5". */
  apy: string
  compounding: CompoundingFrequency
  /** Number of months to project. */
  months: number
  contribution: string | null
  contributionFrequency: ContributionFrequency | null
}

export interface SavingsForecastResult {
  /** Projected balance at the end of the horizon. */
  futureBalance: string
  /** Estimated interest earned over the horizon. */
  interest: string
  /** Total contributions added over the horizon. */
  contributed: string
  assumptions: string[]
}

/** Projects a savings balance forward with periodic interest and contributions. */
export function forecastSavings(input: SavingsForecastInput): SavingsForecastResult {
  const assumptions = [
    'finance.calc.assumptionForecast',
    'finance.calc.assumptionNotAdvice',
  ]
  if (input.compounding === 'daily') {
    assumptions.push('finance.calc.assumptionDailyApprox')
  }

  const months = Math.min(Math.max(Math.trunc(input.months), 0), MAX_MONTHS)
  const principal4 = toMinorUnits(input.principal)
  const monthly4 = monthlyContribution4(input.contribution, input.contributionFrequency)
  const pMonths = periodMonths(input.compounding)
  // Nominal fraction credited each period: apy% * periodMonths / 12 / 100.
  const periodFraction =
    pMonths > 0
      ? divRoundHalfUp(percentToScaled(input.apy) * BigInt(pMonths), 12n * 100n)
      : 0n

  let balance4 = principal4
  for (let m = 1; m <= months; m += 1) {
    balance4 += monthly4
    if (pMonths > 0 && m % pMonths === 0) {
      balance4 += moneyTimesFraction(balance4, periodFraction)
    }
  }

  const contributed4 = monthly4 * BigInt(months)
  const interest4 = balance4 - principal4 - contributed4

  return {
    futureBalance: fromMinorUnits(balance4),
    interest: fromMinorUnits(interest4 > 0n ? interest4 : 0n),
    contributed: fromMinorUnits(contributed4),
    assumptions,
  }
}

export interface GoalProgress {
  /** Progress percent toward the goal (integer, rounded, may exceed 100). */
  percent: number
  /** Amount still needed (0 once reached). */
  remaining: string
  reached: boolean
}

/** Progress of a current balance toward a savings goal. */
export function goalProgress(current: string, goal: string | null): GoalProgress | null {
  if (!goal) return null
  const goal4 = toMinorUnits(goal)
  if (goal4 <= 0n) return null
  const current4 = toMinorUnits(current)
  const percent = Number(divRoundHalfUp((current4 > 0n ? current4 : 0n) * 100n, goal4))
  const remaining4 = goal4 - current4
  return {
    percent,
    remaining: fromMinorUnits(remaining4 > 0n ? remaining4 : 0n),
    reached: current4 >= goal4,
  }
}

/**
 * Monthly contribution needed to reach a goal in a number of months, ignoring
 * interest (a conservative estimate). Returns "0.0000" if already reached or the
 * horizon is invalid.
 */
export function requiredContribution(
  current: string,
  goal: string | null,
  months: number,
): string {
  if (!goal || months <= 0) return '0.0000'
  const remaining4 = toMinorUnits(goal) - toMinorUnits(current)
  if (remaining4 <= 0n) return '0.0000'
  return fromMinorUnits(divCeil(remaining4, BigInt(Math.trunc(months))))
}
