import { addDays } from './dates.ts'
import { providerFilterFor } from './sources.ts'
import type { FxProviderSource } from './types.ts'

/**
 * Pure Frankfurter v2 provider helpers (Etapa 3C.6 / hotfix 3C.6a). The request
 * carries ONLY the pair, the date and the provider filter — never a user id,
 * household, amount, merchant, transaction or receipt. The rate is extracted
 * LOSSLESSLY from the raw response text (the exact lexical decimal), never via
 * JSON.parse / Number / parseFloat.
 *
 * Frankfurter v2 endpoint: GET /v2/rate/{base}/{quote}?date=YYYY-MM-DD[&providers=ECB|NBM]
 *   → {"date":"2024-01-15","base":"USD","quote":"MDL","rate":17.7315}
 * v2 covers 201 currencies across 84 central banks; NBM (providers=NBM) covers
 * the Moldovan leu (MDL) and 44 other currencies. A provider that does not cover
 * a pair replies 404 {"status":404,...}; an unknown code replies 422.
 */

export interface FxProviderConfig {
  /** e.g. https://api.frankfurter.dev/v2 (pinned, configurable). */
  baseUrl: string
}

const cc = (c: string) => c.trim().toUpperCase().replace(/[^A-Z]/g, '')

/** Builds the Frankfurter v2 rate URL for a pair/date/source. providers filter: ECB/NBM; blend = none. */
export function buildProviderUrl(base: string, quote: string, date: string, source: FxProviderSource, config: FxProviderConfig): string {
  const params = new URLSearchParams({ date })
  const filter = providerFilterFor(source)
  if (filter) params.set('providers', filter)
  return `${config.baseUrl.replace(/\/$/, '')}/rate/${cc(base)}/${cc(quote)}?${params.toString()}`
}

export interface ParsedProviderRate {
  /** The exact lexical decimal string, e.g. '17.7315'. */
  rate: string
  /** The provider's real effective date (weekend/holiday → last published day). */
  effectiveDate: string
}

/**
 * Losslessly extracts the rate and the effective date from a raw Frankfurter v2
 * response. Returns null for an error body ({"status":404|422,...}), a
 * pair/quote mismatch, a missing field, or a non-positive rate — never an
 * invented value.
 */
export function parseFrankfurterRate(rawText: string, quote: string): ParsedProviderRate | null {
  // Error bodies carry a numeric HTTP-ish "status" (404 not found / 422 invalid).
  if (/"status"\s*:\s*\d/.test(rawText)) return null
  const q = cc(quote)
  // Defensive: the response must be for the pair we asked for.
  const quoteMatch = rawText.match(/"quote"\s*:\s*"([A-Za-z]{3})"/)
  if (quoteMatch && quoteMatch[1]!.toUpperCase() !== q) return null
  const dateMatch = rawText.match(/"date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/)
  // The exact lexical decimal under "rate" — never parsed into a Number.
  const rateMatch = rawText.match(/"rate"\s*:\s*(-?\d+(?:\.\d+)?)/)
  if (!dateMatch || !rateMatch) return null
  const rate = rateMatch[1]!
  if (!/^\d+(\.\d+)?$/.test(rate)) return null // reject negative / malformed
  if (/^0+(\.0+)?$/.test(rate)) return null // reject a zero rate (DB requires rate > 0)
  return { rate, effectiveDate: dateMatch[1]! }
}

/** The date + up-to-`maxDays` earlier dates (weekend/holiday backfill window). */
export function backfillDates(date: string, maxDays = 7): string[] {
  const out = [date]
  for (let i = 1; i <= maxDays; i++) out.push(addDays(date, -i))
  return out
}
