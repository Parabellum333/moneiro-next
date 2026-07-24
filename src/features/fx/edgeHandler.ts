import { addDays, daysBetween, isFutureDate, isValidIsoDate } from './dates'
import { chooseReferenceSource } from './sources'
import { buildProviderUrl, parseFrankfurterRate } from './provider'
import type { FxProviderConfig } from './provider'
import { rateKindFor } from './types'
import type { FxProviderSource, FxRateKind, FxTaxResidency, FxWarning } from './types'

/**
 * The pure fx-rates request handler (Etapa 3C.6). All I/O is injected, so the
 * whole policy — validation, cache-first, one external call on a miss, cooldown,
 * up-to-7-day backfill with a real effective date, "never a future rate",
 * idempotent save and missing_rate (no invented fallback) — is unit-tested here.
 * The Deno edge function wires the same logic to real dependencies.
 */

const ISO_CCY = /^[A-Z]{3}$/
export const MAX_HISTORY_DAYS = 3660 // ~10 years back
export const BACKFILL_DAYS = 7
export const DEFAULT_COOLDOWN_SECONDS = 3600
const STALE_DAYS = 3

export interface StoredRate {
  id: string
  base: string
  quote: string
  rate: string
  source: FxProviderSource
  rateKind: FxRateKind
  rateDate: string
  effectiveDate: string
  isStale: boolean
  providerKey?: string
}

export interface SyncState {
  lastAttemptMs: number
  lastStatus: 'ok' | 'missing' | 'error'
}

export interface ProviderResponse {
  ok: boolean
  status: number
  text: string
}

export interface SaveRateInput {
  base: string
  quote: string
  source: FxProviderSource
  rateKind: FxRateKind
  rate: string
  rateDate: string
  effectiveDate: string
  isStale: boolean
  providerKey: string
}

export interface FxHandlerDeps {
  today(): string
  nowMs(): number
  getCachedRate(base: string, quote: string, source: FxProviderSource, date: string): Promise<StoredRate | null>
  getBackfillRate(base: string, quote: string, source: FxProviderSource, fromDate: string, minDate: string): Promise<StoredRate | null>
  saveRate(row: SaveRateInput): Promise<StoredRate>
  fetchProvider(url: string): Promise<ProviderResponse>
  getSyncState(base: string, quote: string, source: FxProviderSource): Promise<SyncState | null>
  recordSync(base: string, quote: string, source: FxProviderSource, status: 'ok' | 'missing' | 'error', effectiveDate?: string): Promise<void>
  config: FxProviderConfig & { cooldownSeconds?: number }
}

export interface FxHandlerInput {
  base: string
  quote: string
  date: string
  residency?: FxTaxResidency
  /** 'AUTO' (default) picks by residency+coverage; otherwise a forced source. */
  source?: 'AUTO' | FxProviderSource
}

export type FxHandlerResult =
  | {
      status: 'ok'
      rate: StoredRate
      requestedDate: string
      effectiveDate: string
      staleDays: number
      warnings: FxWarning[]
      isReference: true
      externalCalls: number
    }
  | { status: 'missing_rate'; requestedDate: string; source: FxProviderSource; externalCalls: number }
  | { status: 'invalid'; code: string }

function staleWarnings(staleDays: number, extra: FxWarning[] = []): FxWarning[] {
  const w = [...extra]
  if (staleDays > STALE_DAYS && !w.includes('stale_rate')) w.push('stale_rate')
  return w
}

export async function handleFxRates(input: FxHandlerInput, deps: FxHandlerDeps): Promise<FxHandlerResult> {
  const base = (input.base ?? '').toUpperCase()
  const quote = (input.quote ?? '').toUpperCase()
  const date = input.date
  if (!ISO_CCY.test(base) || !ISO_CCY.test(quote)) return { status: 'invalid', code: 'invalid_currency' }
  if (base === quote) return { status: 'invalid', code: 'identity' } // the caller handles identity (rate 1)
  if (!isValidIsoDate(date)) return { status: 'invalid', code: 'invalid_date' }
  const today = deps.today()
  if (isFutureDate(date, today)) return { status: 'invalid', code: 'future_date' }
  if (daysBetween(today, date) > MAX_HISTORY_DAYS) return { status: 'invalid', code: 'date_out_of_range' }

  const source: FxProviderSource =
    input.source && input.source !== 'AUTO' ? input.source : chooseReferenceSource(base, quote, input.residency ?? 'OTHER').source

  // 1. Exact cache hit — zero external calls.
  const cached = await deps.getCachedRate(base, quote, source, date)
  if (cached) {
    const staleDays = Math.max(0, daysBetween(date, cached.effectiveDate))
    return { status: 'ok', rate: cached, requestedDate: date, effectiveDate: cached.effectiveDate, staleDays, warnings: staleWarnings(staleDays), isReference: true, externalCalls: 0 }
  }

  // 2. Cooldown — a recent failed/missing attempt suppresses another provider hit.
  const cooldown = deps.config.cooldownSeconds ?? DEFAULT_COOLDOWN_SECONDS
  const sync = await deps.getSyncState(base, quote, source)
  const inCooldown =
    sync != null &&
    (sync.lastStatus === 'error' || sync.lastStatus === 'missing') &&
    (deps.nowMs() - sync.lastAttemptMs) / 1000 < cooldown

  let externalCalls = 0
  if (!inCooldown) {
    externalCalls = 1
    let resp: ProviderResponse
    try {
      resp = await deps.fetchProvider(buildProviderUrl(base, quote, date, source, deps.config))
    } catch {
      resp = { ok: false, status: 0, text: '' }
    }
    if (resp.ok) {
      const parsed = parseFrankfurterRate(resp.text, quote)
      if (parsed && !isFutureDate(parsed.effectiveDate, today)) {
        const staleDays = Math.max(0, daysBetween(date, parsed.effectiveDate))
        const saved = await deps.saveRate({
          base,
          quote,
          source,
          rateKind: rateKindFor(source),
          rate: parsed.rate,
          rateDate: date,
          effectiveDate: parsed.effectiveDate,
          isStale: staleDays > STALE_DAYS,
          providerKey: `frankfurter:${source}`,
        })
        await deps.recordSync(base, quote, source, 'ok', parsed.effectiveDate)
        return { status: 'ok', rate: saved, requestedDate: date, effectiveDate: parsed.effectiveDate, staleDays, warnings: staleWarnings(staleDays), isReference: true, externalCalls }
      }
      await deps.recordSync(base, quote, source, 'missing')
    } else {
      // A provider outage must NOT overwrite a valid rate; fall through to cache.
      await deps.recordSync(base, quote, source, 'error')
    }
  }

  // 3. Provider miss / outage / cooldown → last cached rate within the window.
  const prev = await deps.getBackfillRate(base, quote, source, date, addDays(date, -BACKFILL_DAYS))
  if (prev) {
    const staleDays = Math.max(0, daysBetween(date, prev.effectiveDate))
    return { status: 'ok', rate: prev, requestedDate: date, effectiveDate: prev.effectiveDate, staleDays, warnings: staleWarnings(staleDays, ['previous_rate_used']), isReference: true, externalCalls }
  }
  return { status: 'missing_rate', requestedDate: date, source, externalCalls }
}
