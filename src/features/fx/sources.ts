import type { FxProviderSource, FxRateKind, FxTaxResidency } from './types.ts'
import { rateKindFor } from './types.ts'

/**
 * Source coverage + selection. NBM (official) is preferred when the tax
 * residency is Moldova AND the pair is covered by the NBM; otherwise the ECB
 * official reference is used where covered; otherwise a Frankfurter blended
 * reference. The choice is explainable and never invents coverage.
 */

/** ECB reference-rate currencies (quoted against EUR). */
export const ECB_CURRENCIES: ReadonlySet<string> = new Set([
  'EUR', 'USD', 'JPY', 'BGN', 'CZK', 'DKK', 'GBP', 'HUF', 'PLN', 'RON', 'SEK', 'CHF', 'ISK', 'NOK',
  'TRY', 'AUD', 'BRL', 'CAD', 'CNY', 'HKD', 'IDR', 'ILS', 'INR', 'KRW', 'MXN', 'MYR', 'NZD', 'PHP',
  'SGD', 'THB', 'ZAR',
])

const norm = (c: string) => c.trim().toUpperCase()

/** ECB covers a pair when both currencies are in the ECB reference set. */
export function ecbCovers(base: string, quote: string): boolean {
  return ECB_CURRENCIES.has(norm(base)) && ECB_CURRENCIES.has(norm(quote))
}

/** The NBM (Moldova) publishes official rates for pairs involving the leu. */
export function nbmCovers(base: string, quote: string): boolean {
  return norm(base) === 'MDL' || norm(quote) === 'MDL'
}

export interface SourceChoice {
  source: FxProviderSource
  rateKind: FxRateKind
  /** Human-readable reason for the choice. */
  reason: string
}

/**
 * Chooses the reference source for a pair given residency + coverage. This is
 * the SUGGESTED reference; the user may still pick BANK_ACTUAL or MANUAL.
 */
export function chooseReferenceSource(base: string, quote: string, residency: FxTaxResidency): SourceChoice {
  if (residency === 'MD' && nbmCovers(base, quote)) {
    return { source: 'NBM', rateKind: rateKindFor('NBM'), reason: 'MD residency, NBM covers the pair' }
  }
  if (ecbCovers(base, quote)) {
    return { source: 'ECB', rateKind: rateKindFor('ECB'), reason: 'ECB reference covers the pair' }
  }
  return { source: 'FRANKFURTER_BLEND', rateKind: rateKindFor('FRANKFURTER_BLEND'), reason: 'no official coverage — global blended reference' }
}

/** The Frankfurter `providers` filter value for a source (blend = none). */
export function providerFilterFor(source: FxProviderSource): string | null {
  if (source === 'ECB') return 'ECB'
  if (source === 'NBM') return 'NBM'
  return null // FRANKFURTER_BLEND — no filter
}
