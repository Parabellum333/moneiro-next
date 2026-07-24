import { addDays } from './dates'
import { providerFilterFor } from './sources'
import type { FxProviderSource } from './types'

/**
 * Pure Frankfurter provider helpers (Etapa 3C.6). The request carries ONLY the
 * pair, the date and the provider filter — never a user id, household, amount,
 * merchant, transaction or receipt. The rate is extracted LOSSLESSLY from the
 * raw response text (the exact lexical decimal), never via JSON.parse/Number.
 */

export interface FxProviderConfig {
  /** e.g. https://api.frankfurter.dev/v1 (pinned, configurable). */
  baseUrl: string
}

/** Builds the Frankfurter URL for a pair/date/source. providers filter: ECB/NBM; blend = none. */
export function buildProviderUrl(base: string, quote: string, date: string, source: FxProviderSource, config: FxProviderConfig): string {
  const params = new URLSearchParams({ base: base.toUpperCase(), symbols: quote.toUpperCase() })
  const filter = providerFilterFor(source)
  if (filter) params.set('providers', filter)
  return `${config.baseUrl.replace(/\/$/, '')}/${date}?${params.toString()}`
}

export interface ParsedProviderRate {
  /** The exact lexical decimal string, e.g. '1.1392'. */
  rate: string
  /** The provider's real effective date. */
  effectiveDate: string
}

/**
 * Losslessly extracts the rate for `quote` and the effective `date` from raw
 * Frankfurter JSON text. Returns null if the pair is not present.
 */
export function parseFrankfurterRate(rawText: string, quote: string): ParsedProviderRate | null {
  const q = quote.toUpperCase().replace(/[^A-Z]/g, '')
  const dateMatch = rawText.match(/"date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/)
  const rateMatch = rawText.match(new RegExp(`"${q}"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)`))
  if (!dateMatch || !rateMatch) return null
  const rate = rateMatch[1]!
  if (!/^-?\d+(\.\d+)?$/.test(rate)) return null
  return { rate, effectiveDate: dateMatch[1]! }
}

/** The date + up-to-`maxDays` earlier dates (weekend/holiday backfill window). */
export function backfillDates(date: string, maxDays = 7): string[] {
  const out = [date]
  for (let i = 1; i <= maxDays; i++) out.push(addDays(date, -i))
  return out
}
