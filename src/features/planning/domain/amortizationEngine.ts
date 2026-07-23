import { fromMinorUnits, roundToDecimals, toMinorUnits } from '@/features/finance/money'
import {
  RATE_SCALE,
  divRoundHalfUp,
  moneyTimesFraction,
  percentToScaled,
} from '@/features/finance/calcMath'
import { addMonthsISO } from '@/features/finance/loanCalculations'
import { daysBetween } from '@/features/finance/interestEstimate'
import { addDays } from '../safeToSpend'

/**
 * Deterministic amortization engine — pure, no Supabase, no UI, no float. All
 * money is exact BigInt (scale-4 minor units) rounded to the currency's decimals
 * per instalment; internal precision is always higher than the display. The
 * schedule is generated from the contract + rate history + real balance, never
 * persisted, so projections cannot drift. Every result is an ESTIMATE — the
 * lender's own figures may differ.
 */

export type AmortizationMethod =
  | 'annuity'
  | 'equal_principal'
  | 'interest_only'
  | 'balloon'
  | 'manual'
export type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'annually'
export type DayCountBasis = 'actual_365' | 'actual_360'
export type CalcMethod = 'nominal_periodic' | 'daily_actual'
export type RowStatus = 'paid' | 'due' | 'projected'

export interface RatePeriod {
  effectiveFrom: string // YYYY-MM-DD
  annualRate: string // decimal percent string
}

export interface ScheduleInput {
  /** Opening principal for this schedule (contract principal or current owed). */
  principal: string
  ratePeriods: RatePeriod[]
  method: AmortizationMethod
  frequency: Frequency
  /** Number of instalments to generate. */
  installments: number
  /** Contract anchor date (not used for stepping — firstPaymentDate is). */
  startDate: string
  /** First instalment date; every later date is anchored to it. */
  firstPaymentDate: string
  calcMethod: CalcMethod
  dayCountBasis: DayCountBasis
  balloonAmount: string | null
  /** Leading interest-only instalments (0 = none). */
  interestOnlyInstallments: number
  periodicFee: string | null
  currencyDecimals: number
  /** For method 'manual': the lender-set instalment amount. */
  manualPayment?: string | null
  /** Instalments already paid (marks row status paid/due/projected). */
  paidInstallments?: number
}

export interface ScheduleRow {
  number: number
  date: string
  openingBalance: string
  totalPayment: string
  principal: string
  interest: string
  fee: string
  balloon: string
  closingBalance: string
  annualRate: string
  status: RowStatus
}

export interface ScheduleResult {
  rows: ScheduleRow[]
  /** Estimated level instalment (excludes the periodic fee). */
  contractualPayment: string
  totalPrincipal: string
  totalInterest: string
  totalFees: string
  totalRepaid: string
  payoffDate: string | null
  installmentsRemaining: number
  /** True when a manual payment never covers the interest (balance would grow). */
  paymentBelowInterest: boolean
}

const PERIODS_PER_YEAR: Record<Frequency, bigint> = {
  weekly: 52n,
  biweekly: 26n,
  monthly: 12n,
  quarterly: 4n,
  annually: 1n,
}

const MAX_ROWS = 2000

/** The instalment date for index i (0-based), anchored to firstPaymentDate. */
function instalmentDate(first: string, freq: Frequency, i: number): string {
  switch (freq) {
    case 'weekly':
      return addDays(first, i * 7)
    case 'biweekly':
      return addDays(first, i * 14)
    case 'monthly':
      return addMonthsISO(first, i)
    case 'quarterly':
      return addMonthsISO(first, i * 3)
    case 'annually':
      return addMonthsISO(first, i * 12)
  }
}

/** Applicable annual rate for a date: the latest period whose effective_from is
 *  on or before the date (else the earliest period, else 0). */
function rateFor(periods: RatePeriod[], date: string): string {
  if (periods.length === 0) return '0'
  const sorted = [...periods].sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1))
  let rate = sorted[0]!.annualRate
  for (const p of sorted) {
    if (p.effectiveFrom <= date) rate = p.annualRate
    else break
  }
  return rate
}

/** Periodic interest fraction (RATE_SCALE) for a period. */
function periodicFraction(
  annualRate: string,
  freq: Frequency,
  calc: CalcMethod,
  basis: DayCountBasis,
  days: number,
): bigint {
  const rateScaled = percentToScaled(annualRate) // rate% × 1e12
  if (calc === 'daily_actual') {
    const basisDays = basis === 'actual_360' ? 360n : 365n
    return divRoundHalfUp(rateScaled * BigInt(Math.max(0, days)), 100n * basisDays)
  }
  return divRoundHalfUp(rateScaled, 100n * PERIODS_PER_YEAR[freq])
}

/** Level instalment that amortizes `balance` to `balloon` over `n` periods at
 *  the given periodic fraction (BigInt). For a zero rate it is a plain split. */
function levelPayment(balance4: bigint, fraction: bigint, n: number, balloon4: bigint): bigint {
  if (n <= 0) return balance4
  if (fraction <= 0n) return divRoundHalfUp(balance4 - balloon4, BigInt(n))
  // factor = (1 + r)^n at RATE_SCALE.
  let factor = RATE_SCALE
  const one = RATE_SCALE + fraction
  for (let i = 0; i < n; i += 1) factor = divRoundHalfUp(factor * one, RATE_SCALE)
  const denom = RATE_SCALE * (factor - RATE_SCALE)
  const numer = (balance4 * factor - balloon4 * RATE_SCALE) * fraction
  return divRoundHalfUp(numer, denom)
}

export function generateSchedule(input: ScheduleInput): ScheduleResult {
  const decimals = input.currencyDecimals
  const round = (v4: bigint) => toMinorUnits(roundToDecimals(fromMinorUnits(v4), decimals))
  const n = Math.min(Math.max(0, Math.trunc(input.installments)), MAX_ROWS)
  const balloon4 = input.balloonAmount ? toMinorUnits(input.balloonAmount) : 0n
  const fee4 = input.periodicFee ? round(toMinorUnits(input.periodicFee)) : 0n
  const paid = Math.max(0, Math.trunc(input.paidInstallments ?? 0))
  const interestOnlyLead = Math.max(0, Math.trunc(input.interestOnlyInstallments))
  const manual4 = input.manualPayment ? toMinorUnits(input.manualPayment) : 0n

  let balance = toMinorUnits(input.principal)
  const rows: ScheduleRow[] = []
  let totalPrincipal = 0n
  let totalInterest = 0n
  let totalFees = 0n
  let paymentBelowInterest = false

  // Equal-principal fixed principal, and a first-rate level payment estimate.
  const firstRate = rateFor(input.ratePeriods, instalmentDate(input.firstPaymentDate, input.frequency, 0))
  const firstFraction = periodicFraction(firstRate, input.frequency, input.calcMethod, input.dayCountBasis, 30)
  const equalPrincipal4 = n > 0 ? round(divRoundHalfUp(balance - balloon4, BigInt(n))) : 0n
  const amortRows = Math.max(1, n - interestOnlyLead)
  let level4 = levelPayment(balance, firstFraction, amortRows, balloon4)
  let lastRate = firstRate
  let prevDate = input.startDate

  for (let i = 1; i <= n && balance > 0n; i += 1) {
    const date = instalmentDate(input.firstPaymentDate, input.frequency, i - 1)
    const annualRate = rateFor(input.ratePeriods, date)
    const days = daysBetween(prevDate, date)
    const fraction = periodicFraction(annualRate, input.frequency, input.calcMethod, input.dayCountBasis, days)
    const opening = balance
    const interest = round(moneyTimesFraction(opening, fraction))
    const isLast = i === n
    const inInterestOnlyLead = i <= interestOnlyLead

    // Re-solve the level payment when the rate changes (annuity/balloon).
    if ((input.method === 'annuity' || input.method === 'balloon') && annualRate !== lastRate) {
      const remaining = Math.max(1, n - i + 1)
      level4 = levelPayment(opening, fraction, remaining, balloon4)
      lastRate = annualRate
    }

    let principal: bigint
    let balloonPaid = 0n

    if (input.method === 'interest_only' || inInterestOnlyLead) {
      principal = isLast ? opening : 0n
      if (isLast) balloonPaid = balloon4 > 0n ? balloon4 : 0n
    } else if (input.method === 'equal_principal') {
      principal = isLast ? opening - balloon4 : equalPrincipal4
      if (isLast && balloon4 > 0n) balloonPaid = balloon4
    } else if (input.method === 'manual') {
      const payment = manual4
      principal = payment - interest
      if (payment <= interest) paymentBelowInterest = true
      if (principal >= opening - balloon4) {
        principal = opening - balloon4
        if (balloon4 > 0n) balloonPaid = balloon4
      }
    } else {
      // annuity / balloon
      principal = isLast ? opening - balloon4 : level4 - interest
      if (principal > opening - balloon4) principal = opening - balloon4
      if (isLast && balloon4 > 0n) balloonPaid = balloon4
    }

    if (principal < 0n) principal = 0n // manual payment below interest: no reduction
    const closing = opening - principal - balloonPaid
    const totalPayment = principal + interest + balloonPaid + fee4

    totalPrincipal += principal + balloonPaid
    totalInterest += interest
    totalFees += fee4

    const status: RowStatus =
      i <= paid ? 'paid' : i === paid + 1 ? 'due' : 'projected'

    rows.push({
      number: i,
      date,
      openingBalance: fromMinorUnits(opening),
      totalPayment: fromMinorUnits(totalPayment),
      principal: fromMinorUnits(principal),
      interest: fromMinorUnits(interest),
      fee: fromMinorUnits(fee4),
      balloon: fromMinorUnits(balloonPaid),
      closingBalance: fromMinorUnits(closing < 0n ? 0n : closing),
      annualRate,
      status,
    })

    balance = closing
    prevDate = date
    if (input.method === 'manual' && paymentBelowInterest && closing >= opening) {
      // Balance is not decreasing; stop projecting an endless schedule.
      break
    }
  }

  const last = rows[rows.length - 1]
  return {
    rows,
    contractualPayment: fromMinorUnits(
      input.method === 'manual' ? manual4 : round(level4),
    ),
    totalPrincipal: fromMinorUnits(totalPrincipal),
    totalInterest: fromMinorUnits(totalInterest),
    totalFees: fromMinorUnits(totalFees),
    totalRepaid: fromMinorUnits(totalPrincipal + totalInterest + totalFees),
    payoffDate: last && balance <= 0n ? last.date : null,
    installmentsRemaining: rows.filter((r) => r.status !== 'paid').length,
    paymentBelowInterest,
  }
}
