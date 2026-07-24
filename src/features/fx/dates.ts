/**
 * Pure ISO-date (YYYY-MM-DD) arithmetic — no Date object, so it is deterministic
 * and timezone-free. Used for staleness, the weekend/holiday backfill window and
 * the "never a future rate" guard.
 */

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/

export function isValidIsoDate(iso: string): boolean {
  if (!ISO_RE.test(iso)) return false
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  if (m < 1 || m > 12 || d < 1) return false
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!
  return d <= dim
}

/** Days since 1970-01-01 (civil calendar algorithm; no Date). */
export function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const yy = m <= 2 ? y - 1 : y
  const era = Math.floor((yy >= 0 ? yy : yy - 399) / 400)
  const yoe = yy - era * 400
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}

/** Signed calendar-day difference a - b. */
export function daysBetween(a: string, b: string): number {
  return dayNumber(a) - dayNumber(b)
}

/** iso shifted by `delta` days, formatted YYYY-MM-DD. */
export function addDays(iso: string, delta: number): string {
  const z = dayNumber(iso) + delta + 719468
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const y = yoe + era * 400
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1
  const m = mp + (mp < 10 ? 3 : -9)
  const yr = m <= 2 ? y + 1 : y
  return `${String(yr).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** True when `iso` is strictly after `today`. */
export function isFutureDate(iso: string, today: string): boolean {
  return daysBetween(iso, today) > 0
}
