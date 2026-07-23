import { fromMinorUnits, roundToDecimals, toMinorUnits } from '@/features/finance/money'
import {
  RATE_SCALE,
  divRoundHalfUp,
  moneyTimesFraction,
  percentToScaled,
  powFixed,
} from '@/features/finance/calcMath'
import { addMonthsISO } from '@/features/finance/loanCalculations'
import { addDays } from '../safeToSpend'

/**
 * Deterministic savings-projection engine — pure, no Supabase, no UI, no float.
 * Money is exact BigInt (scale-4 minor units) rounded to the currency's decimals;
 * rates use the RATE_SCALE (12-decimal) fixed point. Every future value is an
 * ESTIMATE — the bank's real figures are what get recorded as income. Nothing
 * here is ever persisted.
 */

export type RateKind = 'APR' | 'APY'
export type InterestMethod = 'simple' | 'compound'
export type Compounding =
  | 'daily'
  | 'monthly'
  | 'quarterly'
  | 'annually'
  | 'at_maturity'
  | 'none'
export type ContributionTiming = 'begin' | 'end'
export type PenaltyType = 'none' | 'fixed' | 'percentage'

/** Compounding periods per year. `at_maturity`/`none` mean a single period. */
export function periodsPerYear(c: Compounding): number {
  switch (c) {
    case 'daily':
      return 365
    case 'monthly':
      return 12
    case 'quarterly':
      return 4
    default:
      return 1 // annually, at_maturity, none
  }
}

const MAX_PERIODS = 100_000

/** ln is not needed: the per-period rate for an APY uses an exact nth root found
 *  by binary search on (1 + r)^n = 1 + APY, monotone in r. Precision = RATE_SCALE. */
function nthRootRate(onePlusApy: bigint, n: number): bigint {
  if (n <= 1) return onePlusApy - RATE_SCALE
  let lo = 0n
  let hi = onePlusApy - RATE_SCALE // r < APY
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2n
    const p = powFixed(RATE_SCALE + mid, n)
    if (p < onePlusApy) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2n
}

/**
 * The per-period growth fraction (RATE_SCALE) for one compounding period.
 * APR: simply annualRate/periods. APY: the nth root so that compounding the
 * result over a year yields exactly the stated APY.
 */
export function periodicRate(
  annualRatePercent: string,
  rateKind: RateKind,
  perYear: number,
): bigint {
  const annual = percentToScaled(annualRatePercent) // rate% × 1e12 → fraction × 1e12? no: percent
  // percentToScaled returns rate * 1e12 where rate is the PERCENT number; divide by 100.
  const annualFraction = divRoundHalfUp(annual, 100n) // e.g. 5% → 0.05 at RATE_SCALE
  if (annualFraction <= 0n || perYear <= 0) return 0n
  if (rateKind === 'APR') {
    return divRoundHalfUp(annualFraction, BigInt(perYear))
  }
  // APY: (1 + r)^perYear = 1 + APY
  return nthRootRate(RATE_SCALE + annualFraction, perYear)
}

/** Effective annual yield (APY, percent string) for display. */
export function effectiveApy(
  annualRatePercent: string,
  rateKind: RateKind,
  perYear: number,
): string {
  if (rateKind === 'APY') return roundToDecimals(annualRatePercent, 4)
  const r = periodicRate(annualRatePercent, 'APR', perYear)
  const grown = powFixed(RATE_SCALE + r, perYear) // (1 + APR/n)^n
  const apyFraction = grown - RATE_SCALE // as RATE_SCALE fraction
  // fraction → percent: ×100. apyFraction is scale-1e12; percent = fraction*100.
  const percentScaled = apyFraction * 100n // still /1e12 to read as percent
  // Convert 1e12-scaled percent to a 4-decimal string.
  const percent4 = divRoundHalfUp(percentScaled, 10n ** 8n) // 1e12 → 1e4
  return fromMinorUnits(percent4)
}

export interface ProjectionInput {
  /** Opening balance. */
  principal: string
  annualRate: string // percent
  rateKind: RateKind
  method: InterestMethod
  compounding: Compounding
  /** Number of compounding periods to project. */
  periods: number
  /** Contribution added each compounding period ('' or '0' = none). */
  contributionPerPeriod?: string | null
  contributionTiming?: ContributionTiming
  currencyDecimals: number
}

export interface ProjectionResult {
  futureValue: string
  totalContributions: string
  /** Estimated interest earned over the horizon. */
  totalInterest: string
  principal: string
}

/**
 * Projects a balance forward. Compound interest iterates period-by-period so
 * contributions (begin/end of period) are handled exactly. Simple interest
 * accrues on the principal only (contributions are added without compounding),
 * matching interest = principal × rate × time.
 */
export function projectSavings(input: ProjectionInput): ProjectionResult {
  const decimals = input.currencyDecimals
  const round = (v4: bigint) => toMinorUnits(roundToDecimals(fromMinorUnits(v4), decimals))
  const n = Math.min(Math.max(0, Math.trunc(input.periods)), MAX_PERIODS)
  const perYear = periodsPerYear(input.compounding)
  const contribution4 = input.contributionPerPeriod
    ? round(toMinorUnits(input.contributionPerPeriod))
    : 0n
  const timing = input.contributionTiming ?? 'end'
  const principal4 = toMinorUnits(input.principal)

  if (input.method === 'simple') {
    // Simple interest on the principal over n periods at the per-period rate.
    const r = periodicRate(input.annualRate, input.rateKind, perYear)
    const perPeriodInterest = round(moneyTimesFraction(principal4, r))
    const interest4 = perPeriodInterest * BigInt(n)
    const contributions4 = contribution4 * BigInt(n)
    const fv4 = principal4 + interest4 + contributions4
    return {
      futureValue: fromMinorUnits(fv4),
      totalContributions: fromMinorUnits(contributions4),
      totalInterest: fromMinorUnits(interest4),
      principal: fromMinorUnits(principal4),
    }
  }

  // Compound: iterate.
  const r = periodicRate(input.annualRate, input.rateKind, perYear)
  let balance = principal4
  let totalInterest = 0n
  let totalContributions = 0n
  for (let i = 0; i < n; i += 1) {
    if (timing === 'begin' && contribution4 > 0n) {
      balance += contribution4
      totalContributions += contribution4
    }
    const interest = round(moneyTimesFraction(balance, r))
    balance += interest
    totalInterest += interest
    if (timing === 'end' && contribution4 > 0n) {
      balance += contribution4
      totalContributions += contribution4
    }
  }
  return {
    futureValue: fromMinorUnits(balance),
    totalContributions: fromMinorUnits(totalContributions),
    totalInterest: fromMinorUnits(totalInterest),
    principal: fromMinorUnits(principal4),
  }
}

export interface DepositInput {
  principal: string
  annualRate: string
  rateKind: RateKind
  method: InterestMethod
  compounding: Compounding
  termMonths: number
  /** User-entered withholding tax rate (percent), or null (never invented). */
  withholdingTaxRate?: string | null
  earlyWithdrawalPenaltyType?: PenaltyType
  earlyWithdrawalPenaltyValue?: string | null
  currencyDecimals: number
}

export interface DepositResult {
  maturityValueGross: string
  grossInterest: string
  withholdingTax: string
  netInterest: string
  maturityValueNet: string
}

/** The compounding periods a term of `months` spans for this compounding. */
export function periodsForTerm(months: number, compounding: Compounding): number {
  const m = Math.max(0, Math.trunc(months))
  switch (compounding) {
    case 'daily':
      return Math.round((m * 365) / 12)
    case 'monthly':
      return m
    case 'quarterly':
      return Math.round(m / 3)
    default:
      return Math.max(1, Math.round(m / 12)) // annually / at_maturity / none
  }
}

/**
 * A term deposit's value at maturity. Gross interest, the estimated withholding
 * tax (only if the user supplied a rate) and the net value. `at_maturity`/`none`
 * accrue simple interest over the whole term.
 */
export function depositMaturity(input: DepositInput): DepositResult {
  const decimals = input.currencyDecimals
  const round = (v4: bigint) => toMinorUnits(roundToDecimals(fromMinorUnits(v4), decimals))
  const principal4 = toMinorUnits(input.principal)
  const method: InterestMethod =
    input.compounding === 'at_maturity' || input.compounding === 'none'
      ? 'simple'
      : input.method

  const proj = projectSavings({
    principal: input.principal,
    annualRate: input.annualRate,
    rateKind: input.rateKind,
    method,
    compounding: input.compounding === 'at_maturity' || input.compounding === 'none'
      ? 'annually'
      : input.compounding,
    periods:
      input.compounding === 'at_maturity' || input.compounding === 'none'
        ? // simple interest over the whole term (years)
          Math.max(1, Math.round(input.termMonths / 12))
        : periodsForTerm(input.termMonths, input.compounding),
    currencyDecimals: decimals,
  })

  const gross4 = toMinorUnits(proj.totalInterest)
  const wh4 = input.withholdingTaxRate
    ? round(moneyTimesFraction(gross4, divRoundHalfUp(percentToScaled(input.withholdingTaxRate), 100n)))
    : 0n
  const netInterest4 = gross4 - wh4
  return {
    maturityValueGross: fromMinorUnits(principal4 + gross4),
    grossInterest: fromMinorUnits(gross4),
    withholdingTax: fromMinorUnits(wh4),
    netInterest: fromMinorUnits(netInterest4),
    maturityValueNet: fromMinorUnits(principal4 + netInterest4),
  }
}

export interface EarlyWithdrawalResult {
  penalty: string
  estimatedValue: string
}

/** Estimated cost of breaking a deposit early. Percentage penalties apply to the
 *  principal; a fixed penalty is a flat amount. Estimate only. */
export function earlyWithdrawalEstimate(
  principal: string,
  penaltyType: PenaltyType,
  penaltyValue: string | null | undefined,
  currencyDecimals: number,
): EarlyWithdrawalResult {
  const round = (v4: bigint) => toMinorUnits(roundToDecimals(fromMinorUnits(v4), currencyDecimals))
  const principal4 = toMinorUnits(principal)
  let penalty4 = 0n
  if (penaltyType === 'fixed' && penaltyValue) {
    penalty4 = round(toMinorUnits(penaltyValue))
  } else if (penaltyType === 'percentage' && penaltyValue) {
    penalty4 = round(moneyTimesFraction(principal4, divRoundHalfUp(percentToScaled(penaltyValue), 100n)))
  }
  const value4 = principal4 - penalty4
  return {
    penalty: fromMinorUnits(penalty4),
    estimatedValue: fromMinorUnits(value4 < 0n ? 0n : value4),
  }
}

export interface GoalProjectionInput {
  target: string
  current: string
  /** Contribution the user plans per period (may be ''/'0'). */
  contributionPerPeriod?: string | null
  /** For a goal linked to an interest-bearing account. */
  annualRate?: string | null
  rateKind?: RateKind
  compounding?: Compounding
  /** Periods per year of the contribution cadence (weekly 52 / biweekly 26 / monthly 12). */
  contributionsPerYear: number
  currencyDecimals: number
}

export interface GoalProjectionResult {
  remaining: string
  /** Contribution/period needed to reach the target by a given number of periods. */
  requiredPerPeriod: string | null
  /** Periods until the goal is reached at the current contribution (null = never). */
  periodsToReach: number | null
  /** Same, ignoring interest (contributions only). */
  periodsToReachNoInterest: number | null
  reached: boolean
}

/** The per-contribution-period growth rate for a goal's linked account, if any. */
function goalPeriodRate(input: GoalProjectionInput): bigint {
  if (!input.annualRate || !input.rateKind || !input.compounding) return 0n
  // Convert the annual rate to the CONTRIBUTION period so the timeline is uniform.
  return periodicRate(input.annualRate, input.rateKind, input.contributionsPerYear)
}

/**
 * Goal maths: remaining amount, the contribution per period required to reach it
 * within `targetPeriods`, and how many periods the current contribution needs
 * (with and without interest). Never invents money.
 */
export function goalProjection(
  input: GoalProjectionInput,
  targetPeriods: number | null,
): GoalProjectionResult {
  const decimals = input.currencyDecimals
  const round = (v4: bigint) => toMinorUnits(roundToDecimals(fromMinorUnits(v4), decimals))
  const target4 = toMinorUnits(input.target)
  const current4 = toMinorUnits(input.current)
  const remaining4 = target4 - current4 > 0n ? target4 - current4 : 0n
  const contribution4 = input.contributionPerPeriod ? toMinorUnits(input.contributionPerPeriod) : 0n
  const r = goalPeriodRate(input)

  if (remaining4 <= 0n) {
    return {
      remaining: '0.0000',
      requiredPerPeriod: '0.0000',
      periodsToReach: 0,
      periodsToReachNoInterest: 0,
      reached: true,
    }
  }

  // Required contribution to reach the target in exactly targetPeriods periods.
  let requiredPerPeriod: string | null = null
  if (targetPeriods && targetPeriods > 0) {
    if (r <= 0n) {
      requiredPerPeriod = fromMinorUnits(round(divRoundHalfUp(remaining4, BigInt(targetPeriods))))
    } else {
      // target = current·(1+r)^N + PMT·((1+r)^N − 1)/r  (end-of-period)
      const factor = powFixed(RATE_SCALE + r, targetPeriods) // (1+r)^N
      const grownCurrent4 = moneyTimesFraction(current4, factor)
      const needFromContrib4 = target4 - grownCurrent4
      if (needFromContrib4 <= 0n) {
        requiredPerPeriod = '0.0000'
      } else {
        // PMT = need · r / ((1+r)^N − 1)
        const annuityFactor = factor - RATE_SCALE // ((1+r)^N − 1) at RATE_SCALE
        const pmt4 = divRoundHalfUp(moneyTimesFraction(needFromContrib4, r) * RATE_SCALE, annuityFactor)
        requiredPerPeriod = fromMinorUnits(round(pmt4))
      }
    }
  }

  // Periods to reach at the current contribution (iterate; cap to avoid runaway).
  const iterate = (rate: bigint): number | null => {
    if (contribution4 <= 0n && rate <= 0n) return null
    let balance = current4
    for (let i = 1; i <= MAX_PERIODS; i += 1) {
      const interest = rate > 0n ? round(moneyTimesFraction(balance, rate)) : 0n
      balance += interest + contribution4
      if (balance >= target4) return i
      if (interest + contribution4 <= 0n) return null
    }
    return null
  }

  return {
    remaining: fromMinorUnits(remaining4),
    requiredPerPeriod,
    periodsToReach: iterate(r),
    periodsToReachNoInterest: iterate(0n),
    reached: false,
  }
}

// ---------------------------------------------------------------------------
// Date-driven projection: contributions at their own frequency (weekly /
// biweekly / monthly), interest compounded at a SEPARATE frequency (daily /
// monthly / quarterly / annually). Deterministic calendar: weekly = +7 days,
// biweekly = +14, monthly/quarterly/annually anchored (clamping 29/30/31 and
// leap years via addMonthsISO). Exact BigInt throughout. Contributions are never
// added after the end (target) date.
// ---------------------------------------------------------------------------

export type ContributionFrequency = 'weekly' | 'biweekly' | 'monthly'

const MAX_DATE_STEPS = 20_000

function advanceDate(start: string, freq: Compounding | ContributionFrequency, i: number): string {
  switch (freq) {
    case 'weekly':
      return addDays(start, 7 * i)
    case 'biweekly':
      return addDays(start, 14 * i)
    case 'daily':
      return addDays(start, i)
    case 'quarterly':
      return addMonthsISO(start, 3 * i)
    case 'annually':
    case 'at_maturity':
      return addMonthsISO(start, 12 * i)
    default: // monthly / none
      return addMonthsISO(start, i)
  }
}

/** Boundary dates strictly after `start`, up to and including `until`. */
function boundaryDates(start: string, freq: Compounding | ContributionFrequency, until: string): string[] {
  const out: string[] = []
  for (let i = 1; i <= MAX_DATE_STEPS; i += 1) {
    const d = advanceDate(start, freq, i)
    if (d > until) break
    out.push(d)
  }
  return out
}

export interface DatedProjectionInput {
  principal: string
  annualRate: string
  rateKind: RateKind
  compounding: Compounding
  contributionPerPeriod?: string | null
  contributionFrequency: ContributionFrequency
  contributionTiming?: ContributionTiming
  startDate: string
  /** Target/end date — the projection horizon (contributions stop here). */
  endDate: string
  currencyDecimals: number
}

export function projectSavingsByDate(input: DatedProjectionInput): ProjectionResult {
  const decimals = input.currencyDecimals
  const round = (v4: bigint) => toMinorUnits(roundToDecimals(fromMinorUnits(v4), decimals))
  const principal4 = toMinorUnits(input.principal)
  const contribution4 = input.contributionPerPeriod ? round(toMinorUnits(input.contributionPerPeriod)) : 0n
  const timing = input.contributionTiming ?? 'end'
  const r = periodicRate(input.annualRate, input.rateKind, periodsPerYear(input.compounding))

  if (input.endDate <= input.startDate) {
    return {
      futureValue: fromMinorUnits(principal4),
      totalContributions: '0.0000',
      totalInterest: '0.0000',
      principal: fromMinorUnits(principal4),
    }
  }

  const interestDates = new Set(boundaryDates(input.startDate, input.compounding, input.endDate))
  const bounds = boundaryDates(input.startDate, input.contributionFrequency, input.endDate)
  // 'end' contributes at each period end; 'begin' shifts one period earlier
  // (first at the start date), so contributions earn one more period of interest.
  const contribDates =
    timing === 'begin'
      ? bounds.length > 0
        ? [input.startDate, ...bounds.slice(0, bounds.length - 1)]
        : []
      : bounds
  const contribCount = new Map<string, number>()
  for (const d of contribDates) contribCount.set(d, (contribCount.get(d) ?? 0) + 1)

  const allDates = Array.from(new Set([...interestDates, ...contribDates])).sort()
  let balance = principal4
  let totalInterest = 0n
  let totalContributions = 0n
  for (const date of allDates) {
    const c = contribCount.get(date) ?? 0
    if (timing === 'begin' && c > 0) {
      const add = contribution4 * BigInt(c)
      balance += add
      totalContributions += add
    }
    if (interestDates.has(date) && r > 0n) {
      const interest = round(moneyTimesFraction(balance, r))
      balance += interest
      totalInterest += interest
    }
    if (timing === 'end' && c > 0) {
      const add = contribution4 * BigInt(c)
      balance += add
      totalContributions += add
    }
  }

  return {
    futureValue: fromMinorUnits(balance),
    totalContributions: fromMinorUnits(totalContributions),
    totalInterest: fromMinorUnits(totalInterest),
    principal: fromMinorUnits(principal4),
  }
}
