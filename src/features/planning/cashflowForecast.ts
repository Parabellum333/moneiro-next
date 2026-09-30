import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import { addDays } from './safeToSpend'
import type { CalendarItem } from './billCalendar'

/**
 * Track C, CI-A3 — the projected balance of the household's spendable money,
 * day by day, per currency.
 *
 * Start: today's balance of every account marked available for spending
 * (active, not a liability) — the same eligibility Safe-to-Spend uses. Then
 * each scheduled calendar item moves that balance on its due date (overdue
 * items count today, because they still have to be paid). No estimate of
 * variable spending is added, and currencies are never converted or mixed.
 */

/** Occurrences are materialized 62 days ahead; the forecast stays inside that. */
export const FORECAST_DAYS = 60

export interface ForecastAccount {
  id: string
  currency: string
  balance: string
  is_liability: boolean
  is_archived: boolean
  available_for_spending: boolean
}

export interface ForecastPoint {
  date: string
  balance: string
}

export interface CurrencyForecast {
  currency: string
  start: string
  end: string
  points: ForecastPoint[]
  lowest: ForecastPoint
  /** First day the projected balance goes below zero, or null. */
  firstNegative: ForecastPoint | null
}

export interface ForecastInput {
  today: string
  days?: number
  accounts: readonly ForecastAccount[]
  items: readonly CalendarItem[]
}

interface Movement {
  date: string
  currency: string
  delta: bigint
}

/** How one scheduled item changes spendable money, possibly in two currencies. */
function movementsFor(item: CalendarItem, date: string, spendable: Set<string>): Movement[] {
  const isSpendable = (id: string | null): boolean => id === null || spendable.has(id)
  const amount = toMinorUnits(item.amount)
  switch (item.kind) {
    case 'income':
      return isSpendable(item.fromAccountId) ? [{ date, currency: item.currency, delta: amount }] : []
    case 'expense':
      return isSpendable(item.fromAccountId) ? [{ date, currency: item.currency, delta: -amount }] : []
    case 'debt':
      // The paying account is not recorded on the debt; the instalment is an
      // obligation of spendable money either way.
      return [{ date, currency: item.currency, delta: -amount }]
    case 'transfer': {
      const from = item.fromAccountId !== null && spendable.has(item.fromAccountId)
      const to = item.toAccountId !== null && spendable.has(item.toAccountId)
      const moves: Movement[] = []
      if (from) moves.push({ date, currency: item.currency, delta: -amount })
      if (to) {
        moves.push({
          date,
          currency: item.toCurrency ?? item.currency,
          delta: toMinorUnits(item.toAmount ?? item.amount),
        })
      }
      return moves
    }
  }
}

export function forecastCashflow(input: ForecastInput): CurrencyForecast[] {
  const days = input.days ?? FORECAST_DAYS
  const end = addDays(input.today, days)
  const spendableAccounts = input.accounts.filter(
    (a) => a.available_for_spending && !a.is_liability && !a.is_archived,
  )
  const spendable = new Set(spendableAccounts.map((a) => a.id))

  const start = new Map<string, bigint>()
  for (const a of spendableAccounts) {
    start.set(a.currency, (start.get(a.currency) ?? 0n) + toMinorUnits(a.balance))
  }

  const movements: Movement[] = []
  for (const item of input.items) {
    if (item.date > end) continue
    const date = item.date < input.today ? input.today : item.date
    movements.push(...movementsFor(item, date, spendable))
  }

  // Forecast only currencies that actually hold spendable money.
  const currencies = [...start.keys()].sort()
  return currencies.map((currency) => {
    const byDate = new Map<string, bigint>()
    for (const m of movements) {
      if (m.currency !== currency) continue
      byDate.set(m.date, (byDate.get(m.date) ?? 0n) + m.delta)
    }
    let running = start.get(currency) ?? 0n
    const points: ForecastPoint[] = []
    let lowest: ForecastPoint | null = null
    let lowestValue = 0n
    let firstNegative: ForecastPoint | null = null
    for (let i = 0; i <= days; i += 1) {
      const date = addDays(input.today, i)
      running += byDate.get(date) ?? 0n
      const point = { date, balance: fromMinorUnits(running) }
      points.push(point)
      if (lowest === null || running < lowestValue) {
        lowest = point
        lowestValue = running
      }
      if (firstNegative === null && running < 0n) firstNegative = point
    }
    return {
      currency,
      start: fromMinorUnits(start.get(currency) ?? 0n),
      end: points[points.length - 1]!.balance,
      points,
      lowest: lowest!,
      firstNegative,
    }
  })
}

/** The earliest projected shortfall across currencies (for Today's alert). */
export function earliestShortfall(
  forecasts: readonly CurrencyForecast[],
): { currency: string; date: string; balance: string } | null {
  let best: { currency: string; date: string; balance: string } | null = null
  for (const f of forecasts) {
    if (!f.firstNegative) continue
    if (!best || f.firstNegative.date < best.date) {
      best = { currency: f.currency, date: f.firstNegative.date, balance: f.firstNegative.balance }
    }
  }
  return best
}

export interface ForecastChartGeometry {
  line: string
  /** y of the zero balance line, or null when every point is above zero. */
  zeroY: number | null
}

/**
 * SVG coordinates for one currency's forecast. The vertical scale spans the
 * lowest to the highest point (including zero when the balance goes
 * negative) and is computed on exact minor units; only pixel coordinates
 * become numbers.
 */
export function forecastChartGeometry(
  forecast: CurrencyForecast,
  width: number,
  height: number,
  pad: number,
): ForecastChartGeometry {
  const values = forecast.points.map((p) => toMinorUnits(p.balance))
  let min = values.reduce((a, b) => (b < a ? b : a), values[0] ?? 0n)
  let max = values.reduce((a, b) => (b > a ? b : a), values[0] ?? 0n)
  if (min > 0n) min = 0n
  if (max === min) max = min + 1n
  const span = max - min
  const innerW = width - 2 * pad
  const innerH = height - 2 * pad
  const y = (v: bigint): number =>
    Math.round((height - pad) * 100 - Number(((v - min) * BigInt(innerH * 100)) / span)) / 100
  const last = Math.max(forecast.points.length - 1, 1)
  const x = (i: number): number => Math.round((pad + (i / last) * innerW) * 100) / 100
  return {
    line: values.map((v, i) => `${x(i)},${y(v)}`).join(' '),
    zeroY: min < 0n ? y(0n) : null,
  }
}
