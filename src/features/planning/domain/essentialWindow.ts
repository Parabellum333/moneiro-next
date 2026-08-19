import { addMonthsISO } from '@/features/finance/loanCalculations'

/**
 * Premium 1.0 Gate 9b-e-d-b — the averaging window for essential spending.
 *
 * The window this replaces was `occurred_at >= today - 3 * 30 days` with NO
 * upper bound, which was wrong twice over:
 *
 *   - 90 days is not three months. Across March–May it is three days short;
 *     across December–February it is two days long. The divisor was always 3,
 *     so the average was quietly scaled by whatever the calendar happened to
 *     give that quarter.
 *   - With no upper bound, a transaction dated in the FUTURE (a scheduled
 *     rent, a mis-typed year) was averaged into the current month's essentials
 *     as if it had already been spent.
 *
 * The replacement is a closed, exact, three-calendar-month window ending on the
 * household's own reporting day:
 *
 *     until = today
 *     since = addMonthsISO(today, -months) + 1 day
 *
 * Adding the day is what makes it EXACTLY three months rather than three
 * months and a day — the divisor is 3, so the window it divides must be three
 * months of history, not three months plus one double-counted day.
 *
 * Month-end clamping falls out of `addMonthsISO`, and it lands on exactly the
 * right answer: for `today = 2026-05-31`, three months back clamps to
 * 2026-02-28 and the window becomes 2026-03-01 .. 2026-05-31 — March, April
 * and May, three whole calendar months. In a leap year the same date clamps to
 * 2024-02-29 and the window is still 2024-03-01 .. 2024-05-31.
 *
 * Pure: no clock, no `Date` parsing of a `YYYY-MM-DD` string (which is
 * timezone-dependent in some engines), no floats. The caller passes the day it
 * wants, and `useProfileToday()` is the only thing that should ever produce it.
 */

/** How many calendar months of history the average is computed over. */
export const ESSENTIAL_WINDOW_MONTHS = 3

export interface EssentialWindow {
  /** First day included, `YYYY-MM-DD`. */
  since: string
  /** Last day included, `YYYY-MM-DD` — the household's reporting day. */
  until: string
  /** The divisor for the monthly average. Always the month count, never days. */
  months: number
}

export function essentialSpendWindow(
  today: string,
  months: number = ESSENTIAL_WINDOW_MONTHS,
): EssentialWindow {
  const span = Math.max(1, Math.trunc(months))
  const startExclusive = addMonthsISO(today, -span)
  return { since: nextDay(startExclusive), until: today, months: span }
}

/**
 * The day after `iso`, by calendar arithmetic on the date parts alone.
 *
 * Deliberately not `new Date(iso)`: that parses a bare `YYYY-MM-DD` as UTC
 * midnight, and every later local-time accessor then shifts it by the browser's
 * offset — west of Greenwich it reads back as the PREVIOUS day. Here the parts
 * never leave integer arithmetic.
 */
function nextDay(iso: string): string {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number)
  if (d < daysInMonth(y, m)) return stamp(y, m, d + 1)
  if (m < 12) return stamp(y, m + 1, 1)
  return stamp(y + 1, 1, 1)
}

function daysInMonth(year: number, month1: number): number {
  const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (month1 === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  return lengths[month1 - 1] ?? 31
}

function stamp(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
