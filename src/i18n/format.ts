import { isolateValue } from './bidi'
import { resolveLocale } from './localeRegistry'

/**
 * Etapa 5A — locale-aware display formatters built on Intl. Kept pure and
 * locale-explicit so number/date/currency output never diverges across the app.
 *
 * Rules: the LOCALE comes from the profile/UI (a BCP-47 tag — a region variant
 * like `ro-MD` or `de-DE` is honoured); the CURRENCY comes from the financial
 * value (never the language); the TIMEZONE comes from the profile. Currency
 * codes are never hard-coded here. Never build translated sentences by
 * concatenation — format values, then interpolate them into a full string.
 *
 * These are DISPLAY-only. Monetary arithmetic stays exact (decimal-string /
 * BigInt) elsewhere; `formatMoney` in features/finance/money keeps that role.
 */

/** A bare language tag uses the registry's Intl default (ro → ro-RO); a full
 *  BCP-47 tag (with a region/script subtag) is honoured as given. */
function toIntl(locale: string): string {
  if (!locale) return 'en-US'
  if (locale.includes('-')) return locale
  return resolveLocale(locale)?.intlLocale ?? locale
}

function numberFormat(locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  try {
    return new Intl.NumberFormat(toIntl(locale), options)
  } catch {
    return new Intl.NumberFormat('en-US', options)
  }
}
function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat(toIntl(locale), options)
  } catch {
    return new Intl.DateTimeFormat('en-US', options)
  }
}

export function formatNumber(value: number, locale: string, options?: Intl.NumberFormatOptions): string {
  return isolateValue(numberFormat(locale, options).format(value), locale)
}

/** Formats a currency amount. The currency comes from the value's currency (an
 *  ISO-4217 code), never from the language; it drives the 0/2/3-decimal rules. */
export function formatCurrency(value: number, locale: string, currency: string, options?: Intl.NumberFormatOptions): string {
  return isolateValue(numberFormat(locale, { style: 'currency', currency, ...options }).format(value), locale)
}

export function formatPercent(value: number, locale: string, fractionDigits = 0): string {
  return isolateValue(numberFormat(locale, { style: 'percent', minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits }).format(value), locale)
}

export function formatDate(value: Date | number, locale: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  return isolateValue(dateFormat(locale, options).format(value), locale)
}

/** Date + time. The timezone comes from the profile (falls back to the runtime). */
export function formatDateTime(value: Date | number, locale: string, timeZone?: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }): string {
  return isolateValue(dateFormat(locale, timeZone ? { ...options, timeZone } : options).format(value), locale)
}

/** Relative time (e.g. "in 3 days", "acum 2 ore"). `unit` is an Intl unit. */
export function formatRelativeTime(value: number, unit: Intl.RelativeTimeFormatUnit, locale: string, options?: Intl.RelativeTimeFormatOptions): string {
  try {
    return new Intl.RelativeTimeFormat(toIntl(locale), { numeric: 'auto', ...options }).format(value, unit)
  } catch {
    return new Intl.RelativeTimeFormat('en-US', { numeric: 'auto', ...options }).format(value, unit)
  }
}

/** A grammatical list ("A, B and C" / "A, B și C") — never hand-concatenated. */
export function formatList(items: readonly string[], locale: string, options?: Intl.ListFormatOptions): string {
  try {
    return new Intl.ListFormat(toIntl(locale), { style: 'long', type: 'conjunction', ...options }).format(items)
  } catch {
    return items.join(', ')
  }
}

/** A duration from parts (e.g. { hours, minutes }). Uses the modern Intl
 *  DurationFormat when present, else a numeric-unit fallback. */
export function formatDuration(parts: { years?: number; months?: number; weeks?: number; days?: number; hours?: number; minutes?: number; seconds?: number }, locale: string, options?: { style?: 'long' | 'short' | 'narrow' }): string {
  const intl = toIntl(locale)
  const DF = (Intl as unknown as { DurationFormat?: new (l: string, o: object) => { format: (p: object) => string } }).DurationFormat
  if (DF) {
    try {
      return new DF(intl, { style: options?.style ?? 'short' }).format(parts)
    } catch {
      /* fall through */
    }
  }
  const nf = (unit: Intl.NumberFormatOptions['unit']) => numberFormat(locale, { style: 'unit', unit, unitDisplay: options?.style ?? 'short' })
  const order: [keyof typeof parts, Intl.NumberFormatOptions['unit']][] = [
    ['years', 'year'], ['months', 'month'], ['weeks', 'week'], ['days', 'day'], ['hours', 'hour'], ['minutes', 'minute'], ['seconds', 'second'],
  ]
  const pieces = order.filter(([k]) => parts[k]).map(([k, unit]) => nf(unit).format(parts[k]!))
  return pieces.length ? formatList(pieces, locale, { type: 'unit' }) : nf('second').format(0)
}
