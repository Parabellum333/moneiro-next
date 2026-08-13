import { supportedValues } from './currencies'

const FALLBACK_TIME_ZONES = [
  'UTC',
  'Europe/Bucharest',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Athens',
  'Europe/Moscow',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Australia/Sydney',
]

/** Full IANA time-zone list when the engine exposes it, else a curated set. */
export function listTimeZones(): string[] {
  return supportedValues('timeZone') ?? FALLBACK_TIME_ZONES
}

/** Best-effort detection of the browser's IANA time zone. */
export function detectTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return tz || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** Reads an instant's calendar-day parts in a given IANA zone — never via a
 * locale-formatted string (locale output isn't a guaranteed-stable shape),
 * always via `formatToParts` so year/month/day are read directly. */
function calendarDateInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/**
 * A calendar date (`YYYY-MM-DD`) for a given instant, timezone-aware.
 *
 * Premium 1.0 Gate 1/1d — canonical home for every user-facing "what
 * calendar day is it" computation in the app. `new Date().toISOString()
 * .slice(0, 10)` is always the UTC calendar day, regardless of the user;
 * near midnight in any zone west or east of UTC that silently disagrees
 * with the user's own day.
 *
 * `timeZone` should be the household's own `profiles.timezone` wherever
 * available (see `useProfileToday()` in `src/features/profile/
 * useProfileToday.ts`, which supplies it automatically) — the deliberately
 * stored "reporting day" for financial data, not necessarily wherever a
 * device physically is right now. Omitted (or blank) falls back to the
 * browser's own resolved zone (`detectTimeZone()`), still a real IANA
 * zone, never a silent UTC guess. Only if resolving the date in a zone
 * genuinely fails (a corrupted/invalid stored IANA string) does this fall
 * back one step further: first to the browser zone, then to UTC only as
 * the last, purely technical resort.
 *
 * `now` is injectable so tests never depend on the machine's real clock or
 * timezone — defaults to the real current instant.
 */
export function todayISO(timeZone?: string, now: Date = new Date()): string {
  const zone = timeZone && timeZone.trim() ? timeZone : detectTimeZone()
  try {
    return calendarDateInZone(now, zone)
  } catch {
    try {
      return calendarDateInZone(now, detectTimeZone())
    } catch {
      return now.toISOString().slice(0, 10)
    }
  }
}
