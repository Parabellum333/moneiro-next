import { addDays, daysBetween, isFutureDate, isValidIsoDate } from './dates.ts'
import { chooseReferenceSource } from './sources.ts'
import { buildProviderUrl, parseFrankfurterRate } from './provider.ts'
import type { FxProviderConfig } from './provider.ts'
import { rateKindFor } from './types.ts'
import type { FxProviderSource, FxRateKind, FxTaxResidency, FxWarning } from './types.ts'

/**
 * The pure fx-rates request handler (Etapa 3C.6; unified onto the real Deno
 * runtime path in Security Gate 5S.7c.1b). All I/O is injected, so the whole
 * policy — validation, cache-first, one external call on a miss, cooldown,
 * per-user provider-call quota, up-to-7-day backfill with a real effective
 * date, "never a future rate", idempotent save and missing_rate (no invented
 * fallback) — is unit-tested here. `supabase/functions/fx-rates/index.ts`
 * imports and calls `handleFxRates` directly (relative import, explicit `.ts`
 * extensions throughout this module so Deno can resolve it) — this is the
 * SAME function executed in production, not a separate port. `.ts` extensions
 * are required by Deno's module resolution and are explicitly permitted on
 * the Vite/tsc side by `allowImportingTsExtensions` (tsconfig.app.json).
 */

const ISO_CCY = /^[A-Z]{3}$/
export const MAX_HISTORY_DAYS = 3660 // ~10 years back
export const BACKFILL_DAYS = 7
export const DEFAULT_COOLDOWN_SECONDS = 3600
const STALE_DAYS = 3
const BLEND: FxProviderSource = 'FRANKFURTER_BLEND'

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

/** Result of one atomic per-user quota check (Security Gate 5S.7c.1). */
export interface QuotaResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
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
  /**
   * Atomically checks and consumes one unit of the CALLING USER's real-
   * provider-call quota (already bound to their user id by the caller — this
   * pure handler never sees or needs a user id itself). Called immediately
   * before each real provider fetch attempt — never on a cache hit, and
   * never while a cooldown suppresses the attempt entirely. Returns `null`
   * if the check itself could not be performed (e.g. the underlying RPC
   * failed) — the handler then fails closed (`quota_unavailable`) rather
   * than guessing the user is within budget.
   */
  consumeProviderQuota(): Promise<QuotaResult | null>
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
  /** Security Gate 5S.7c.1 — the user's real-provider-call quota is exhausted. */
  | { status: 'rate_limited'; retryAfterSeconds: number }
  /** The quota check itself failed — fail closed, the provider was never called. */
  | { status: 'quota_unavailable' }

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

  const ok = (rate: StoredRate, extra: FxWarning[], externalCalls: number): FxHandlerResult => {
    const staleDays = Math.max(0, daysBetween(date, rate.effectiveDate))
    return { status: 'ok', rate, requestedDate: date, effectiveDate: rate.effectiveDate, staleDays, warnings: staleWarnings(staleDays, extra), isReference: true, externalCalls }
  }

  // 1. Exact cache hit for the preferred source — zero external calls.
  const cached = await deps.getCachedRate(base, quote, source, date)
  if (cached) return ok(cached, [], 0)
  // A pair the preferred provider does not cover may have been resolved earlier
  // via the blend fallback and cached under FRANKFURTER_BLEND. ECB is the only
  // preferred source that can leave such a gap (NBM always covers its MDL pairs),
  // so consult the blend cache before spending a call.
  if (source === 'ECB') {
    const blendCached = await deps.getCachedRate(base, quote, BLEND, date)
    if (blendCached) return ok(blendCached, [], 0)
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
    // Try the preferred source, then the blend as a coverage fallback (the blend
    // draws on all 84 central banks). A transport outage stops the loop so a
    // valid cached rate is never overwritten; a coverage gap (404/422/parse
    // miss) falls through to the next source and, ultimately, missing_rate.
    const attempts: FxProviderSource[] = source === BLEND ? [BLEND] : [source, BLEND]
    let outage = false
    for (const src of attempts) {
      if (src !== source) {
        // The blend rate for this pair/date may already be cached — reuse it.
        const blendCached = await deps.getCachedRate(base, quote, src, date)
        if (blendCached) {
          await deps.recordSync(base, quote, source, 'missing')
          return ok(blendCached, [], externalCalls)
        }
      }

      // Security Gate 5S.7c.1 — consume one unit of the user's real-provider-
      // call quota immediately before this real fetch. A cache hit above (or
      // the cooldown skip before this loop) never reaches this line, so
      // neither ever consumes quota. A failed quota check fails closed; an
      // exhausted quota stops here — the provider is never called, even for
      // a still-untried fallback source.
      const quota = await deps.consumeProviderQuota()
      if (quota === null) return { status: 'quota_unavailable' }
      if (!quota.allowed) return { status: 'rate_limited', retryAfterSeconds: quota.retryAfterSeconds }

      externalCalls++
      let resp: ProviderResponse
      try {
        resp = await deps.fetchProvider(buildProviderUrl(base, quote, date, src, deps.config))
      } catch {
        resp = { ok: false, status: 0, text: '' }
      }
      if (!resp.ok && (resp.status === 0 || resp.status >= 500)) {
        outage = true // transient — do not fall back or overwrite; use the cache
        break
      }
      if (resp.ok) {
        const parsed = parseFrankfurterRate(resp.text, quote)
        if (parsed && !isFutureDate(parsed.effectiveDate, today)) {
          const staleDays = Math.max(0, daysBetween(date, parsed.effectiveDate))
          const saved = await deps.saveRate({
            base,
            quote,
            source: src,
            rateKind: rateKindFor(src),
            rate: parsed.rate,
            rateDate: date,
            effectiveDate: parsed.effectiveDate,
            isStale: staleDays > STALE_DAYS,
            providerKey: `frankfurter:${src}`,
          })
          await deps.recordSync(base, quote, source, 'ok', parsed.effectiveDate)
          return ok(saved, [], externalCalls)
        }
      }
      // Coverage gap for `src` (404/422/parse miss) → try the next source.
    }
    await deps.recordSync(base, quote, source, outage ? 'error' : 'missing')
  }

  // 3. Provider miss / outage / cooldown → last cached rate within the window
  //    (the preferred source, then the blend for a fallback pair).
  const min = addDays(date, -BACKFILL_DAYS)
  const prev =
    (await deps.getBackfillRate(base, quote, source, date, min)) ??
    (source !== BLEND ? await deps.getBackfillRate(base, quote, BLEND, date, min) : null)
  if (prev) return ok(prev, ['previous_rate_used'], externalCalls)
  return { status: 'missing_rate', requestedDate: date, source, externalCalls }
}
