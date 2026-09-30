import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'

/**
 * Track C, CI-A4 — "you can spend X per day".
 *
 * A presentation of the existing Safe-to-Spend result, not a new model: the
 * engine's own `safeToSpend` divided evenly over the days until its own
 * horizon (the next planned income, or its 30-day fallback). Money that is
 * not spent today stays in the balance, so tomorrow's figure grows by itself
 * — no carry-over state is stored anywhere.
 */

export interface DailyAllowance {
  /** Exact, truncated at scale 4; never negative. */
  perDay: string
  /** Days the money has to last: today through the day before the horizon. */
  days: number
}

const dayNumber = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000)

export function dailyAllowance(safeToSpend: string, today: string, horizonEnd: string): DailyAllowance {
  const days = Math.max(dayNumber(horizonEnd) - dayNumber(today), 1)
  const total = toMinorUnits(safeToSpend)
  const perDay = total <= 0n ? 0n : total / BigInt(days)
  return { perDay: fromMinorUnits(perDay), days }
}
