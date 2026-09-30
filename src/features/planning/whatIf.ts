import { fromMinorUnits, isPositiveAmount, toMinorUnits } from '@/features/finance/money'
import { addDays } from './safeToSpend'
import type { CalendarItem } from './billCalendar'
import type { CurrencyForecast } from './cashflowForecast'

/**
 * Track C, CI-A8 — "what if" scenarios over the balance forecast.
 *
 * A scenario is a list of hypothetical changes applied to a COPY of the
 * scheduled items before the forecast runs. Nothing is written anywhere:
 * rules, occurrences and balances stay exactly as they are.
 */

export type ScenarioChange =
  | {
      id: string
      type: 'oneOff'
      kind: 'expense' | 'income'
      amount: string
      currency: string
      date: string
    }
  | { id: string; type: 'skipRule'; ruleId: string }
  | { id: string; type: 'shiftRule'; ruleId: string; days: number }

/** Applies scenario changes to scheduled items (never mutates the input). */
export function applyScenario(
  items: readonly CalendarItem[],
  changes: readonly ScenarioChange[],
): CalendarItem[] {
  const skipped = new Set(changes.flatMap((c) => (c.type === 'skipRule' ? [c.ruleId] : [])))
  const shifts = new Map<string, number>()
  for (const c of changes) {
    if (c.type === 'shiftRule') shifts.set(c.ruleId, (shifts.get(c.ruleId) ?? 0) + c.days)
  }

  const result: CalendarItem[] = []
  for (const item of items) {
    const isRule = item.kind !== 'debt'
    if (isRule && skipped.has(item.sourceId)) continue
    const shift = isRule ? (shifts.get(item.sourceId) ?? 0) : 0
    result.push(shift === 0 ? item : { ...item, date: addDays(item.date, shift) })
  }

  for (const c of changes) {
    if (c.type !== 'oneOff' || !isPositiveAmount(c.amount)) continue
    result.push({
      id: `whatif:${c.id}`,
      date: c.date,
      kind: c.kind,
      amount: fromMinorUnits(toMinorUnits(c.amount)),
      currency: c.currency,
      sourceId: c.id,
      merchant: null,
      categoryId: null,
      accountId: null,
      fromAccountId: null,
      toAccountId: null,
      toAmount: null,
      toCurrency: null,
      isOverdue: false,
    })
  }
  return result.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1))
}

export interface ScenarioComparison {
  currency: string
  baseEnd: string
  scenarioEnd: string
  /** scenarioEnd − baseEnd. */
  endDelta: string
  scenarioLowest: { date: string; balance: string }
  baseFirstNegative: string | null
  scenarioFirstNegative: string | null
}

/** Side-by-side outcome per currency (currencies present in either forecast). */
export function compareScenario(
  base: readonly CurrencyForecast[],
  scenario: readonly CurrencyForecast[],
): ScenarioComparison[] {
  const scenarioBy = new Map(scenario.map((f) => [f.currency, f]))
  return base.flatMap((b) => {
    const s = scenarioBy.get(b.currency)
    if (!s) return []
    return [
      {
        currency: b.currency,
        baseEnd: b.end,
        scenarioEnd: s.end,
        endDelta: fromMinorUnits(toMinorUnits(s.end) - toMinorUnits(b.end)),
        scenarioLowest: s.lowest,
        baseFirstNegative: b.firstNegative?.date ?? null,
        scenarioFirstNegative: s.firstNegative?.date ?? null,
      },
    ]
  })
}

export interface ComparisonGeometry {
  base: string
  scenario: string
  zeroY: number | null
}

/** Both lines on one shared, exact scale (minor units), pixels only as numbers. */
export function comparisonGeometry(
  base: CurrencyForecast,
  scenario: CurrencyForecast,
  width: number,
  height: number,
  pad: number,
): ComparisonGeometry {
  const baseValues = base.points.map((p) => toMinorUnits(p.balance))
  const scenarioValues = scenario.points.map((p) => toMinorUnits(p.balance))
  const all = [...baseValues, ...scenarioValues]
  let min = all.reduce((a, b) => (b < a ? b : a), all[0] ?? 0n)
  let max = all.reduce((a, b) => (b > a ? b : a), all[0] ?? 0n)
  if (min > 0n) min = 0n
  if (max === min) max = min + 1n
  const span = max - min
  const innerW = width - 2 * pad
  const innerH = height - 2 * pad
  const y = (v: bigint): number =>
    Math.round((height - pad) * 100 - Number(((v - min) * BigInt(innerH * 100)) / span)) / 100
  const line = (values: bigint[]): string => {
    const last = Math.max(values.length - 1, 1)
    return values
      .map((v, i) => `${Math.round((pad + (i / last) * innerW) * 100) / 100},${y(v)}`)
      .join(' ')
  }
  return { base: line(baseValues), scenario: line(scenarioValues), zeroY: min < 0n ? y(0n) : null }
}
