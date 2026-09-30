import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import { addDays } from './safeToSpend'
import type { Frequency } from './model'

/**
 * Track C, CI-A2 — detect repeating expenses the household has not turned
 * into a recurring rule yet (subscriptions, rent, utilities).
 *
 * Deterministic and explainable: a series qualifies only when the same
 * merchant, in the same currency, repeats on a regular interval with steady
 * amounts and is still active. Every threshold is an exported constant. The
 * result is a proposal; nothing is created until the user confirms.
 */

export const DETECTION_MIN_OCCURRENCES = 3
export const DETECTION_MIN_YEARLY_OCCURRENCES = 2
/** Amounts may differ from the median by at most this share (10%). */
export const DETECTION_AMOUNT_TOLERANCE_PERCENT = 10n
/** How far back the ledger is read. */
export const DETECTION_LOOKBACK_DAYS = 400

type DetectedFrequency = Extract<Frequency, 'weekly' | 'monthly' | 'yearly'>

/** Inclusive interval bands in days, and the nominal period for staleness. */
const BANDS: Record<DetectedFrequency, { min: number; max: number; period: number }> = {
  weekly: { min: 6, max: 8, period: 7 },
  monthly: { min: 27, max: 34, period: 31 },
  yearly: { min: 355, max: 375, period: 366 },
}

export interface DetectionTransaction {
  id: string
  account_id: string
  category_id: string | null
  merchant: string | null
  description: string | null
  amount: string
  currency: string
  occurred_at: string // YYYY-MM-DD
}

export interface ExistingRule {
  kind: string
  merchant: string | null
  description: string | null
  currency: string
}

export interface RecurringCandidate {
  /** `<merchant key>|<currency>` — stable id used for dismissals. */
  key: string
  label: string
  currency: string
  frequency: DetectedFrequency
  typicalAmount: string
  /** The typical amount expressed per month (weekly × 52 / 12, yearly / 12). */
  monthlyEquivalent: string
  occurrences: number
  firstDate: string
  lastDate: string
  nextExpected: string
  accountId: string
  categoryId: string | null
  transactionIds: string[]
}

export interface DetectionInput {
  today: string
  transactions: readonly DetectionTransaction[]
  existingRules: readonly ExistingRule[]
  dismissedKeys: ReadonlySet<string>
}

/** Lower-case letters and spaces only: "NETFLIX.COM 4431" and "Netflix.com" match. */
export function merchantKey(text: string | null): string {
  if (!text) return ''
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const dayNumber = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000)

function median(values: bigint[]): bigint {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2n
}

function mostCommon<T>(values: readonly T[]): T {
  const counts = new Map<T, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best = values[values.length - 1] as T
  let bestCount = 0
  for (const [v, c] of counts) {
    if (c > bestCount) {
      best = v
      bestCount = c
    }
  }
  return best
}

function classify(intervals: number[]): DetectedFrequency | null {
  for (const frequency of ['weekly', 'monthly', 'yearly'] as const) {
    const band = BANDS[frequency]
    if (intervals.every((d) => d >= band.min && d <= band.max)) return frequency
  }
  return null
}

/** Same day next month (clamped to the month's last day), next week or next year. */
function nextDate(last: string, frequency: DetectedFrequency): string {
  if (frequency === 'weekly') return addDays(last, 7)
  const [y, m, d] = last.split('-').map(Number)
  const months = frequency === 'monthly' ? 1 : 12
  const target = new Date(Date.UTC(y!, m! - 1 + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d!, lastDay))
  return target.toISOString().slice(0, 10)
}

function monthly(amount: bigint, frequency: DetectedFrequency): bigint {
  if (frequency === 'weekly') return (amount * 52n) / 12n
  if (frequency === 'yearly') return amount / 12n
  return amount
}

export function detectRecurring(input: DetectionInput): RecurringCandidate[] {
  const covered = new Set(
    input.existingRules
      .filter((r) => r.kind === 'expense')
      .map((r) => `${merchantKey(r.merchant ?? r.description)}|${r.currency}`),
  )

  const groups = new Map<string, DetectionTransaction[]>()
  for (const tx of input.transactions) {
    const name = merchantKey(tx.merchant ?? tx.description)
    if (!name) continue
    const key = `${name}|${tx.currency}`
    const list = groups.get(key)
    if (list) list.push(tx)
    else groups.set(key, [tx])
  }

  const candidates: RecurringCandidate[] = []
  const todayNumber = dayNumber(input.today)

  for (const [key, list] of groups) {
    if (covered.has(key) || input.dismissedKeys.has(key)) continue
    // One charge per day: same-day duplicates are one billing event.
    const byDay = new Map<string, DetectionTransaction>()
    for (const tx of list) if (!byDay.has(tx.occurred_at)) byDay.set(tx.occurred_at, tx)
    const series = [...byDay.values()].sort((a, b) => (a.occurred_at < b.occurred_at ? -1 : 1))
    if (series.length < DETECTION_MIN_YEARLY_OCCURRENCES) continue

    const days = series.map((tx) => dayNumber(tx.occurred_at))
    const intervals = days.slice(1).map((d, i) => d - days[i]!)
    const frequency = classify(intervals)
    if (!frequency) continue
    const needed = frequency === 'yearly' ? DETECTION_MIN_YEARLY_OCCURRENCES : DETECTION_MIN_OCCURRENCES
    if (series.length < needed) continue

    const amounts = series.map((tx) => toMinorUnits(tx.amount))
    if (amounts.some((a) => a <= 0n)) continue
    const typical = median(amounts)
    const steady = amounts.every((a) => {
      const diff = a > typical ? a - typical : typical - a
      return diff * 100n <= typical * DETECTION_AMOUNT_TOLERANCE_PERCENT
    })
    if (!steady) continue

    // Still active: the last charge is no older than one and a half periods.
    const band = BANDS[frequency]
    if (todayNumber - days[days.length - 1]! > Math.ceil(band.period * 1.5)) continue

    const last = series[series.length - 1]!
    candidates.push({
      key,
      label: (last.merchant ?? last.description ?? '').trim(),
      currency: last.currency,
      frequency,
      typicalAmount: fromMinorUnits(typical),
      monthlyEquivalent: fromMinorUnits(monthly(typical, frequency)),
      occurrences: series.length,
      firstDate: series[0]!.occurred_at,
      lastDate: last.occurred_at,
      nextExpected: nextDate(last.occurred_at, frequency),
      accountId: last.account_id,
      categoryId: mostCommon(series.map((tx) => tx.category_id)),
      transactionIds: series.map((tx) => tx.id),
    })
  }

  return candidates.sort((a, b) =>
    a.currency !== b.currency
      ? a.currency < b.currency
        ? -1
        : 1
      : toMinorUnits(b.monthlyEquivalent) > toMinorUnits(a.monthlyEquivalent)
        ? 1
        : toMinorUnits(b.monthlyEquivalent) < toMinorUnits(a.monthlyEquivalent)
          ? -1
          : a.key < b.key
            ? -1
            : 1,
  )
}

export interface MonthlyTotal {
  currency: string
  count: number
  monthly: string
}

/** "N subscriptions, ~X per month", per currency — never mixed. */
export function monthlyTotals(candidates: readonly RecurringCandidate[]): MonthlyTotal[] {
  const map = new Map<string, { count: number; total: bigint }>()
  for (const c of candidates) {
    const entry = map.get(c.currency) ?? { count: 0, total: 0n }
    entry.count += 1
    entry.total += toMinorUnits(c.monthlyEquivalent)
    map.set(c.currency, entry)
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([currency, e]) => ({ currency, count: e.count, monthly: fromMinorUnits(e.total) }))
}
