import { getSupabaseClient } from '@/lib/supabase/client'
import { buildConversion, identityConversion } from './engine'
import type { ResolvedRate } from './engine'
import { isIdentity } from './fxMath'
import type { FxConversion, FxProviderSource, FxTaxResidency, FxWarning } from './types'

/**
 * Frontend FX access. The rate itself is fetched via the server-side fx-rates
 * edge function (never Frankfurter directly); the amount conversion + provenance
 * are computed by the pure domain engine. FxRateProvider is an abstraction so
 * the provider can be swapped later without touching the UI or transactions.
 */

export interface FxLookupInput {
  base: string
  quote: string
  date: string
  residency?: FxTaxResidency
  source?: 'AUTO' | FxProviderSource
}

export type FxEdgeResponse =
  | {
      status: 'ok'
      rate: string
      base: string
      quote: string
      source: FxProviderSource
      rateKind: 'official_reference' | 'blended_reference'
      requestedDate: string
      effectiveDate: string
      staleDays: number
      isReference: true
      fxRateId: string
      provider?: string
      warnings: FxWarning[]
    }
  | { status: 'identity'; rate: '1' }
  | { status: 'missing_rate'; base: string; quote: string; source: FxProviderSource; requestedDate: string }
  | { status: 'invalid'; code: string }

/** Swappable rate source. The default calls the fx-rates edge function. */
export interface FxRateProvider {
  lookup(input: FxLookupInput): Promise<FxEdgeResponse>
}

export class EdgeFxRateProvider implements FxRateProvider {
  async lookup(input: FxLookupInput): Promise<FxEdgeResponse> {
    // Only the pair, date and source mode are sent — never amount/user/household.
    const { data, error } = await getSupabaseClient().functions.invoke('fx-rates', {
      body: { base: input.base, quote: input.quote, date: input.date, residency: input.residency, source: input.source },
    })
    if (error) throw error
    return data as FxEdgeResponse
  }
}

export type FxConversionOutcome =
  | { status: 'ok'; conversion: FxConversion }
  | { status: 'missing' }
  | { status: 'invalid'; code: string }
  | { status: 'offline' }

export interface ConvertInput extends FxLookupInput {
  amount: string
}

/**
 * Looks up the reference rate and returns a fully-provenanced conversion. Same
 * currency short-circuits to IDENTITY (no network). Provider/network failures
 * surface as an explicit outcome — never an invented rate.
 */
export async function convertWithProvider(provider: FxRateProvider, input: ConvertInput): Promise<FxConversionOutcome> {
  if (isIdentity(input.base, input.quote)) {
    return { status: 'ok', conversion: identityConversion(input.amount, input.base, input.date) }
  }
  let res: FxEdgeResponse
  try {
    res = await provider.lookup(input)
  } catch {
    return { status: 'offline' }
  }
  if (res.status === 'identity') {
    return { status: 'ok', conversion: identityConversion(input.amount, input.base, input.date) }
  }
  if (res.status === 'invalid') return { status: 'invalid', code: res.code }
  if (res.status === 'missing_rate') return { status: 'missing' }

  const resolved: ResolvedRate = {
    rate: res.rate,
    origin: res.source,
    provider: res.provider,
    effectiveDate: res.effectiveDate,
    fxRateId: res.fxRateId,
    rateKind: res.rateKind,
    warnings: res.warnings,
  }
  return { status: 'ok', conversion: buildConversion(input.amount, input.base, input.quote, input.date, resolved) }
}
