import { currencyDecimals } from '@/features/finance/money'
import { cmpDec, parseDec } from './decimal'
import { convertAmount, invertRate, isIdentity, relativeDifferencePercent } from './fxMath'
import { daysBetween } from './dates'
import { isReferenceOrigin } from './types'
import type { FxConversion, FxRateKind, FxRateOrigin, FxWarning } from './types'

/**
 * Turns a resolved rate + amount into a fully-provenanced FxConversion. All
 * arithmetic is exact (decimal strings / BigInt); rounding happens only on the
 * final converted amount, to the quote currency's monetary precision.
 */

/** Beyond this many days old, a reference rate is flagged stale. */
export const STALE_THRESHOLD_DAYS = 3

export interface ResolvedRate {
  /** base → quote as a decimal string. */
  rate: string
  origin: FxRateOrigin
  provider?: string
  /** The provider's real effective date (may precede the requested date). */
  effectiveDate: string
  fxRateId?: string | null
  rateKind?: FxRateKind
  /** Extra warnings from the resolution layer (e.g. previous_rate_used). */
  warnings?: FxWarning[]
}

export function computeStaleDays(requestedDate: string, effectiveDate: string): number {
  return Math.max(0, daysBetween(requestedDate, effectiveDate))
}

/** IDENTITY conversion for the same currency — rate is exactly 1. */
export function identityConversion(amount: string, currency: string, date: string): FxConversion {
  const decimals = currencyDecimals(currency)
  return {
    amount,
    base: currency,
    quote: currency,
    requestedDate: date,
    effectiveDate: date,
    rate: '1',
    inverseRate: '1',
    converted: convertAmount(amount, '1', decimals),
    origin: 'IDENTITY',
    staleDays: 0,
    isReference: false,
    warnings: [],
    provenance: { origin: 'IDENTITY', rateDate: date, effectiveDate: date, note: 'same currency' },
  }
}

/** Builds a conversion from a resolved rate. Same currency short-circuits to identity. */
export function buildConversion(
  amount: string,
  base: string,
  quote: string,
  requestedDate: string,
  resolved: ResolvedRate,
): FxConversion {
  if (isIdentity(base, quote)) return identityConversion(amount, base, requestedDate)

  const decimals = currencyDecimals(quote)
  const staleDays = computeStaleDays(requestedDate, resolved.effectiveDate)
  const warnings: FxWarning[] = [...(resolved.warnings ?? [])]
  if (isReferenceOrigin(resolved.origin) && staleDays > STALE_THRESHOLD_DAYS && !warnings.includes('stale_rate')) {
    warnings.push('stale_rate')
  }

  return {
    amount,
    base: base.toUpperCase(),
    quote: quote.toUpperCase(),
    requestedDate,
    effectiveDate: resolved.effectiveDate,
    rate: resolved.rate,
    inverseRate: invertRate(resolved.rate),
    converted: convertAmount(amount, resolved.rate, decimals),
    origin: resolved.origin,
    provider: resolved.provider,
    fxRateId: resolved.fxRateId ?? null,
    staleDays,
    isReference: isReferenceOrigin(resolved.origin),
    warnings,
    provenance: {
      origin: resolved.origin,
      provider: resolved.provider,
      rateDate: requestedDate,
      effectiveDate: resolved.effectiveDate,
      fxRateId: resolved.fxRateId ?? null,
      rateKind: resolved.rateKind,
    },
  }
}

export interface ReferenceComparison {
  /** Signed percentage difference of the bank rate vs the reference. */
  differencePercent: string
  /** True when the gap is material enough to flag (never says one is wrong). */
  differs: boolean
}

/** How much a BANK_ACTUAL rate differs from a reference — flags, doesn't judge. */
export function compareReferenceToBank(referenceRate: string, bankRate: string, thresholdPercent = '0.5'): ReferenceComparison {
  const pct = relativeDifferencePercent(referenceRate, bankRate)
  const magnitude = pct.startsWith('-') ? pct.slice(1) : pct
  const mag = parseDec(magnitude) ?? parseDec('0')!
  const thr = parseDec(thresholdPercent) ?? parseDec('0.5')!
  const differs = cmpDec(mag, thr) > 0
  return { differencePercent: pct, differs }
}
