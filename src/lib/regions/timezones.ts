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
