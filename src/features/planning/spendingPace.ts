import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'

/**
 * Track C, CI-A6 — spending pace for the current month.
 *
 * Inputs are the exact daily expense summaries the Reports contract already
 * returns (`get_report_cash_flow_daily`), for one currency. Everything here is
 * cumulative sums of those rows — no category guessing, no conversion. The
 * single derived figure is `estimatedMonthEnd`: month-to-date spending
 * divided by the days elapsed and multiplied by the days in the month. It is
 * a plain linear extrapolation and is always presented as an estimate.
 */

export interface PaceDailyRow {
  reportDate: string // YYYY-MM-DD
  currency: string
  expenseAmount: string
}

export interface PaceInput {
  today: string // YYYY-MM-DD
  currency: string
  /** Expense rows covering at least the previous month's first day through today. */
  rows: readonly PaceDailyRow[]
  /** Planned budget total for this month in `currency`, or null when none. */
  budgetPlanned: string | null
}

export interface PacePoint {
  day: number // 1-based day of month
  amount: string // cumulative, exact
}

export interface SpendingPace {
  currency: string
  dayOfMonth: number
  daysInMonth: number
  /** Cumulative spending, day 1 → today. */
  current: PacePoint[]
  /** Cumulative spending of the whole previous month. */
  previous: PacePoint[]
  currentToDate: string
  /** Previous month through the same day number (its total when shorter). */
  previousToSameDay: string
  /** currentToDate − previousToSameDay (negative = spending less). */
  deltaVsPrevious: string
  estimatedMonthEnd: string
  budgetPlanned: string | null
  /** True when the estimate exceeds the planned budget. */
  estimateOverBudget: boolean
  /** True when month-to-date spending already exceeds the planned budget. */
  alreadyOverBudget: boolean
}

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function monthOf(date: string): { year: number; month: number } {
  const [year, month] = date.split('-').map(Number)
  return { year: year!, month: month! }
}

function previousMonth(year: number, month: number): { year: number; month: number } {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }
}

const key = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`

/** Cumulative series for one month from per-day minor-unit totals. */
function cumulative(perDay: Map<number, bigint>, lastDay: number): { points: PacePoint[]; totals: bigint[] } {
  const points: PacePoint[] = []
  const totals: bigint[] = []
  let running = 0n
  for (let day = 1; day <= lastDay; day += 1) {
    running += perDay.get(day) ?? 0n
    totals.push(running)
    points.push({ day, amount: fromMinorUnits(running) })
  }
  return { points, totals }
}

export function computeSpendingPace(input: PaceInput): SpendingPace {
  const { year, month } = monthOf(input.today)
  const prev = previousMonth(year, month)
  const dayOfMonth = Number(input.today.slice(8, 10))
  const daysInMonth = daysIn(year, month)
  const prevDays = daysIn(prev.year, prev.month)
  const currentKey = key(year, month)
  const previousKey = key(prev.year, prev.month)

  const currentDays = new Map<number, bigint>()
  const previousDays = new Map<number, bigint>()
  for (const row of input.rows) {
    if (row.currency !== input.currency) continue
    const rowMonth = row.reportDate.slice(0, 7)
    const day = Number(row.reportDate.slice(8, 10))
    const amount = toMinorUnits(row.expenseAmount)
    if (rowMonth === currentKey && day <= dayOfMonth) {
      currentDays.set(day, (currentDays.get(day) ?? 0n) + amount)
    } else if (rowMonth === previousKey) {
      previousDays.set(day, (previousDays.get(day) ?? 0n) + amount)
    }
  }

  const current = cumulative(currentDays, dayOfMonth)
  const previous = cumulative(previousDays, prevDays)
  const toDate = current.totals[dayOfMonth - 1] ?? 0n
  const prevSame = previous.totals[Math.min(dayOfMonth, prevDays) - 1] ?? 0n
  // Integer division on minor units: the estimate is truncated, never rounded up.
  const estimate = (toDate * BigInt(daysInMonth)) / BigInt(dayOfMonth)
  const budget = input.budgetPlanned === null ? null : toMinorUnits(input.budgetPlanned)

  return {
    currency: input.currency,
    dayOfMonth,
    daysInMonth,
    current: current.points,
    previous: previous.points,
    currentToDate: fromMinorUnits(toDate),
    previousToSameDay: fromMinorUnits(prevSame),
    deltaVsPrevious: fromMinorUnits(toDate - prevSame),
    estimatedMonthEnd: fromMinorUnits(estimate),
    budgetPlanned: input.budgetPlanned,
    estimateOverBudget: budget !== null && estimate > budget,
    alreadyOverBudget: budget !== null && toDate > budget,
  }
}

/** First day of the previous month (the start of the rows a pace needs). */
export function paceRangeStart(today: string): string {
  const { year, month } = monthOf(today)
  const prev = previousMonth(year, month)
  return `${key(prev.year, prev.month)}-01`
}

export interface PaceChartGeometry {
  current: string
  previous: string
  /** Dotted line from today's point to the month-end estimate, or '' before day 1. */
  projection: string
  /** y of the budget line, or null without a budget. */
  budgetY: number | null
}

/**
 * SVG coordinates for the pace chart. The scale is computed on exact minor
 * units (BigInt); only the resulting pixel coordinates become numbers, so no
 * money value is ever converted to floating point.
 */
export function paceChartGeometry(
  pace: SpendingPace,
  width: number,
  height: number,
  pad: number,
): PaceChartGeometry {
  const days = pace.daysInMonth
  const innerW = width - 2 * pad
  const innerH = height - 2 * pad
  const minor = (amount: string): bigint => toMinorUnits(amount)
  const values = [
    ...pace.current.map((p) => minor(p.amount)),
    ...pace.previous.filter((p) => p.day <= days).map((p) => minor(p.amount)),
    minor(pace.estimatedMonthEnd),
    ...(pace.budgetPlanned === null ? [] : [minor(pace.budgetPlanned)]),
  ]
  const max = values.reduce((a, b) => (b > a ? b : a), 1n)
  // Hundredths of a pixel, computed exactly, then scaled once.
  const y = (value: bigint): number =>
    Math.round((height - pad) * 100 - Number((value * BigInt(innerH * 100)) / max)) / 100
  const x = (day: number): number =>
    Math.round((pad + ((day - 1) / Math.max(days - 1, 1)) * innerW) * 100) / 100
  const line = (points: { day: number; amount: string }[]): string =>
    points.map((p) => `${x(p.day)},${y(minor(p.amount))}`).join(' ')

  const last = pace.current[pace.current.length - 1]
  return {
    current: line(pace.current),
    previous: line(pace.previous.filter((p) => p.day <= days)),
    projection: last ? line([last, { day: days, amount: pace.estimatedMonthEnd }]) : '',
    budgetY: pace.budgetPlanned === null ? null : y(minor(pace.budgetPlanned)),
  }
}
