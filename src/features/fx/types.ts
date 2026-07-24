/**
 * FX types (Etapa 3C.6). Provider rates stored in fx_rates are reference rates
 * (NBM/ECB official, or a Frankfurter blend) — never "real bank rates". A
 * transaction may instead carry a BANK_ACTUAL rate the user knows the bank
 * applied, a MANUAL rate, IDENTITY (same currency, exactly 1) or, only for
 * un-provable historical data, LEGACY_UNKNOWN.
 */

/** Sources that can be stored as global reference rates in fx_rates. */
export type FxProviderSource = 'NBM' | 'ECB' | 'FRANKFURTER_BLEND'

/** Kind recorded on a stored fx_rate. */
export type FxRateKind = 'official_reference' | 'blended_reference'

/** The full set of origins a transaction's rate can have. */
export type FxRateOrigin = FxProviderSource | 'BANK_ACTUAL' | 'MANUAL' | 'IDENTITY' | 'LEGACY_UNKNOWN'

export type FxTaxResidency = 'MD' | 'OTHER'

export type FxWarning = 'stale_rate' | 'missing_rate' | 'previous_rate_used' | 'reference_vs_bank_differs'

/** A stored global rate snapshot (one fx_rates row). */
export interface FxRateSnapshot {
  id: string | null
  base: string
  quote: string
  /** Decimal string (never a Number). */
  rate: string
  source: FxProviderSource
  rateKind: FxRateKind
  /** The date the rate is claimed for. */
  rateDate: string
  /** The provider's real effective date (may be earlier — weekend/holiday). */
  providerEffectiveDate: string
  isStale: boolean
  providerKey?: string
}

/** Complete provenance attached to a conversion / transaction rate. */
export interface FxProvenance {
  origin: FxRateOrigin
  provider?: string
  rateDate: string
  effectiveDate: string
  fxRateId?: string | null
  rateKind?: FxRateKind
  note?: string
}

/** The typed result of a conversion. */
export interface FxConversion {
  amount: string
  base: string
  quote: string
  requestedDate: string
  effectiveDate: string
  /** base → quote, decimal string. */
  rate: string
  /** quote → base, decimal string. */
  inverseRate: string
  /** amount × rate, rounded to the quote currency's monetary precision. */
  converted: string
  origin: FxRateOrigin
  provider?: string
  fxRateId?: string | null
  /** Calendar days between requested and effective dates. */
  staleDays: number
  /** True for NBM/ECB/blend reference rates (not BANK_ACTUAL/MANUAL). */
  isReference: boolean
  warnings: FxWarning[]
  provenance: FxProvenance
}

export function rateKindFor(source: FxProviderSource): FxRateKind {
  return source === 'FRANKFURTER_BLEND' ? 'blended_reference' : 'official_reference'
}

export function isReferenceOrigin(origin: FxRateOrigin): boolean {
  return origin === 'NBM' || origin === 'ECB' || origin === 'FRANKFURTER_BLEND'
}
