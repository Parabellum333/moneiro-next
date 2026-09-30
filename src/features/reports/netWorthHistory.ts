import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import type { NetWorthDailyRow } from './reportModel'

/**
 * Track C, CI-A9 — net worth over the selected period, per currency.
 *
 * The rows are the exact end-of-day values the Reports net-worth contract
 * already returns; this only orders them per currency and states how the
 * period ended versus how it started. Currencies are never combined.
 */

export interface NetWorthHistory {
  currency: string
  points: { date: string; value: string }[]
  startDate: string
  start: string
  end: string
  /** end − start. */
  change: string
}

export function netWorthHistory(rows: readonly NetWorthDailyRow[]): Map<string, NetWorthHistory> {
  const byCurrency = new Map<string, NetWorthDailyRow[]>()
  for (const row of rows) {
    const list = byCurrency.get(row.currency)
    if (list) list.push(row)
    else byCurrency.set(row.currency, [row])
  }
  const result = new Map<string, NetWorthHistory>()
  for (const [currency, list] of byCurrency) {
    const sorted = [...list].sort((a, b) => (a.reportDate < b.reportDate ? -1 : 1))
    const first = sorted[0]!
    const last = sorted[sorted.length - 1]!
    result.set(currency, {
      currency,
      points: sorted.map((r) => ({ date: r.reportDate, value: r.netWorth })),
      startDate: first.reportDate,
      start: first.netWorth,
      end: last.netWorth,
      change: fromMinorUnits(toMinorUnits(last.netWorth) - toMinorUnits(first.netWorth)),
    })
  }
  return result
}

/**
 * Sparkline coordinates on an exact min..max scale (minor units); only the
 * pixel coordinates become numbers. A single point draws a flat line.
 */
export function sparklinePoints(history: NetWorthHistory, width: number, height: number, pad: number): string {
  const values = history.points.map((p) => toMinorUnits(p.value))
  let min = values.reduce((a, b) => (b < a ? b : a), values[0] ?? 0n)
  let max = values.reduce((a, b) => (b > a ? b : a), values[0] ?? 0n)
  if (max === min) {
    max += 1n
    min -= 1n
  }
  const span = max - min
  const innerW = width - 2 * pad
  const innerH = height - 2 * pad
  const last = Math.max(values.length - 1, 1)
  const coords = values.map((v, i) => {
    const x = Math.round((pad + (i / last) * innerW) * 100) / 100
    const y = Math.round((height - pad) * 100 - Number(((v - min) * BigInt(innerH * 100)) / span)) / 100
    return `${x},${y}`
  })
  return values.length === 1 ? `${pad},${coords[0]!.split(',')[1]} ${width - pad},${coords[0]!.split(',')[1]}` : coords.join(' ')
}
