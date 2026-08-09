// Etapa 3C.6 (+ hotfix 3C.6a: Frankfurter v2) — fx-rates edge function. The ONLY
// writer of public.fx_rates (service role). Requires an authenticated user, reads
// the cache first, calls Frankfurter v2 (/rate/{base}/{quote}) at most once per
// source on a miss — the preferred source then, only for a coverage gap, the
// global blend — is idempotent + concurrency-safe, backfills up to 7 days for
// weekends/holidays, never returns a future rate, and NEVER sends any
// personal/financial data to the provider (only the pair, date and provider
// filter). Real provider calls are additionally capped at 60/user/rolling-hour
// via the atomic consume_fx_provider_quota() Postgres function (Security Gate
// 5S.7c.1).
//
// Security Gate 5S.7c.1b — this is now a THIN entrypoint: all policy (auth is
// the one exception — see below) lives in `handleFxRates()`
// (src/features/fx/edgeHandler.ts), imported directly (not ported/duplicated).
// The exact same function is what `edgeHandler.test.ts` unit-tests — production
// and tests run the identical implementation. This file only: verifies the
// caller's identity, parses/bounds the HTTP request, wires `FxHandlerDeps` to
// real Postgres/fetch I/O (no decision-making — every `if` that decides an
// outcome lives in the shared handler), and maps `FxHandlerResult` to HTTP.
// Auth stays here because the shared handler is transport-agnostic and never
// sees a user id — `user.id` (below) comes exclusively from the verified
// `userClient.auth.getUser()` result, never from the request body, and is used
// only to key the quota RPC.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleFxRates } from '../../../src/features/fx/edgeHandler.ts'
import type { FxHandlerDeps, StoredRate, SyncState } from '../../../src/features/fx/edgeHandler.ts'
import type { FxProviderSource, FxRateKind } from '../../../src/features/fx/types.ts'

const ISO_CCY = /^[A-Z]{3}$/
const json = (body: unknown, status = 200, extraHeaders?: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extraHeaders } })

// Etapa 11A — fx-rates is called directly from the browser (src/features/fx/
// fxService.ts, via supabase-js functions.invoke()) exactly like checkout-
// create/portal-link/export-household/delete-account, so it needs the same
// allowlist-based CORS handling those four already have (§ 5 P1-7). Same
// convention, duplicated per-function rather than shared, exactly as those
// files already do.
function parseAllowedOrigins(raw: string | undefined): Set<string> {
  if (!raw) return new Set()
  return new Set(raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0))
}

function corsHeaders(originHeader: string | null): Record<string, string> {
  const allowed = parseAllowedOrigins(Deno.env.get('MONEIRO_ALLOWED_ORIGINS'))
  if (!originHeader || !allowed.has(originHeader)) return {}
  // Echoes back only an origin this deployment explicitly approved — never
  // '*', and never an origin this function has not been told to trust.
  return {
    'Access-Control-Allow-Origin': originHeader,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
    Vary: 'Origin',
  }
}

// Security Gate 5S.7c.1b — the real provider is always this official URL,
// UNLESS both an explicit local-test flag (FX_LOCAL_TEST_MODE=1) is set AND
// FX_PROVIDER_BASE_URL resolves to a loopback host. This means a stray/
// misconfigured FX_PROVIDER_BASE_URL can never silently redirect production
// traffic away from the official provider — only a deliberate local test run
// can override it, and only to localhost/127.0.0.1/::1.
const OFFICIAL_PROVIDER_BASE_URL = 'https://api.frankfurter.dev/v2'
function resolveProviderBaseUrl(): string {
  const override = Deno.env.get('FX_PROVIDER_BASE_URL')
  if (!override || Deno.env.get('FX_LOCAL_TEST_MODE') !== '1') return OFFICIAL_PROVIDER_BASE_URL
  try {
    const host = new URL(override).hostname
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return override
  } catch {
    // malformed override — fall through to the official provider
  }
  return OFFICIAL_PROVIDER_BASE_URL
}

// Security Gate 5S.7c.1d — the mock provider (supabase/functions/
// fxmockprovider-localtest) fails closed unless it receives this exact
// header, so this function only ever sends it when `providerBase` is
// genuinely the local-test override (i.e. resolveProviderBaseUrl() already
// confirmed FX_LOCAL_TEST_MODE=1 AND a loopback host — reusing that already-
// computed result rather than re-checking the same condition a second time),
// AND a server-side token is present. There is no client input anywhere in
// this path: FX_LOCAL_MOCK_TOKEN is read only from this function's own
// environment, generated fresh per test run by the test harness — never
// hardcoded, never accepted from the request body/query/URL.
const TOKEN_HEADER = 'x-moneiro-local-fx-token'

type Row = {
  id: string
  base_currency: string
  quote_currency: string
  source: FxProviderSource
  rate_kind: string
  rate: string
  rate_date: string
  provider_effective_date: string
  is_stale: boolean
  provider_key: string | null
}
const SEL = 'id, base_currency, quote_currency, source, rate_kind, rate::text, rate_date, provider_effective_date, is_stale, provider_key'
const toStoredRate = (r: Row): StoredRate => ({
  id: r.id,
  base: r.base_currency,
  quote: r.quote_currency,
  rate: r.rate,
  source: r.source,
  rateKind: r.rate_kind as FxRateKind,
  rateDate: r.rate_date,
  effectiveDate: r.provider_effective_date,
  isStale: r.is_stale,
  providerKey: r.provider_key ?? undefined,
})

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin')
  const cors = corsHeaders(origin)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors)
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'unauthorized' }, 401, cors)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const providerBase = resolveProviderBaseUrl()
    // True only when resolveProviderBaseUrl() actually returned the override
    // (never re-checks FX_LOCAL_TEST_MODE/the loopback host a second time).
    const isLocalMockProvider = providerBase !== OFFICIAL_PROVIDER_BASE_URL
    const localMockToken = isLocalMockProvider ? Deno.env.get('FX_LOCAL_MOCK_TOKEN') : undefined
    const cooldownSeconds = Number(Deno.env.get('FX_PROVIDER_COOLDOWN_SECONDS') ?? '3600')

    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return json({ error: 'unauthorized' }, 401, cors)

    let body: { base?: string; quote?: string; date?: string; residency?: string; source?: string }
    try {
      const text = await req.text()
      if (text.length > 512) return json({ error: 'payload_too_large' }, 413, cors)
      body = JSON.parse(text || '{}')
    } catch {
      return json({ error: 'invalid_body' }, 400, cors)
    }

    const base = (body.base ?? '').toUpperCase()
    const quote = (body.quote ?? '').toUpperCase()
    const sourceInput: 'AUTO' | FxProviderSource =
      body.source === 'NBM' || body.source === 'ECB' || body.source === 'FRANKFURTER_BLEND' ? body.source : 'AUTO'

    const admin = createClient(supabaseUrl, serviceKey)

    const getCachedRate: FxHandlerDeps['getCachedRate'] = async (b, q, s, d) => {
      const { data } = await admin.from('fx_rates').select(SEL).eq('base_currency', b).eq('quote_currency', q).eq('source', s).eq('rate_date', d).maybeSingle()
      return data ? toStoredRate(data as Row) : null
    }

    // Real dependencies for the shared handler. Every function below is pure
    // I/O (a Postgres read/write, or the real network fetch) — no branch here
    // decides an outcome; every decision (`allowed`, `rate_limited`, source
    // fallback, cooldown, …) lives in handleFxRates() itself.
    const deps: FxHandlerDeps = {
      today: () => new Date().toISOString().slice(0, 10),
      nowMs: () => Date.now(),
      getCachedRate,
      getBackfillRate: async (b, q, s, fromDate, minDate) => {
        const { data } = await admin.from('fx_rates').select(SEL).eq('base_currency', b).eq('quote_currency', q).eq('source', s)
          .lte('rate_date', fromDate).gte('rate_date', minDate).order('rate_date', { ascending: false }).limit(1).maybeSingle()
        return data ? toStoredRate(data as Row) : null
      },
      saveRate: async (row) => {
        await admin.from('fx_rates').upsert(
          {
            base_currency: row.base,
            quote_currency: row.quote,
            source: row.source,
            rate_kind: row.rateKind,
            rate: row.rate,
            rate_date: row.rateDate,
            provider_effective_date: row.effectiveDate,
            is_stale: row.isStale,
            provider_key: row.providerKey,
          },
          { onConflict: 'base_currency,quote_currency,rate_date,source', ignoreDuplicates: true },
        )
        const saved = await getCachedRate(row.base, row.quote, row.source, row.rateDate)
        if (!saved) throw new Error('fx_rates upsert did not produce a readable row')
        return saved
      },
      fetchProvider: async (url) => {
        const headers: Record<string, string> = { Accept: 'application/json' }
        // Only ever sent for a real, already-verified local-test override —
        // never for the official provider, and never derived from anything
        // the client supplied.
        if (isLocalMockProvider && localMockToken) headers[TOKEN_HEADER] = localMockToken
        const r = await fetch(url, { headers })
        return { ok: r.ok, status: r.status, text: await r.text() }
      },
      getSyncState: async (b, q, s) => {
        const { data } = await admin.from('fx_sync_state').select('last_attempt_at, last_status').eq('base_currency', b).eq('quote_currency', q).eq('source', s).maybeSingle()
        if (!data) return null
        return { lastAttemptMs: Date.parse(data.last_attempt_at), lastStatus: data.last_status as SyncState['lastStatus'] }
      },
      recordSync: async (b, q, s, status, effectiveDate) => {
        await admin.from('fx_sync_state').upsert(
          { base_currency: b, quote_currency: q, source: s, last_attempt_at: new Date().toISOString(), last_status: status, last_effective_date: effectiveDate ?? null },
          { onConflict: 'base_currency,quote_currency,source' },
        )
      },
      // Security Gate 5S.7c.1 — pure I/O + response-shape mapping only. `user.id`
      // is always the identity verified above via auth.getUser(); the RPC's own
      // defaults (60/hour) are always used — no client input reaches p_limit or
      // p_window_seconds. Whether this consumed unit is `allowed` is decided
      // entirely inside consume_fx_provider_quota() / handleFxRates() — never here.
      consumeProviderQuota: async () => {
        const { data, error } = await admin.rpc('consume_fx_provider_quota', { p_user_id: user.id })
        const row = data?.[0] as { allowed: boolean; remaining: number; retry_after_seconds: number } | undefined
        if (error || !row) return null
        return { allowed: row.allowed, remaining: row.remaining, retryAfterSeconds: row.retry_after_seconds }
      },
      config: { baseUrl: providerBase, cooldownSeconds },
    }

    if (!ISO_CCY.test(base) || !ISO_CCY.test(quote)) return json({ status: 'invalid', code: 'invalid_currency' }, 400, cors)

    const result = await handleFxRates({ base, quote, date: body.date ?? '', residency: body.residency === 'MD' ? 'MD' : 'OTHER', source: sourceInput }, deps)

    switch (result.status) {
      case 'invalid':
        // handleFxRates reports same-currency as `invalid/identity` (it only
        // resolves reference rates) — the Edge Function's own public contract
        // for this case has always been the identity shortcut, unchanged here.
        if (result.code === 'identity') return json({ status: 'identity', rate: '1' }, 200, cors)
        return json({ status: 'invalid', code: result.code }, 400, cors)
      case 'rate_limited':
        return json({ error: 'rate_limited' }, 429, { ...cors, 'Retry-After': String(result.retryAfterSeconds) })
      case 'quota_unavailable':
        return json({ error: 'rate_limit_unavailable' }, 503, cors)
      case 'missing_rate':
        return json({ status: 'missing_rate', base, quote, source: result.source, requestedDate: result.requestedDate, externalCalls: result.externalCalls }, 200, cors)
      case 'ok': {
        const r = result.rate
        // The result reflects the REAL source that served the rate (a blend
        // fallback reports FRANKFURTER_BLEND, never the preferred source it
        // stood in for).
        return json({
          status: 'ok',
          rate: r.rate,
          base: r.base,
          quote: r.quote,
          source: r.source,
          rateKind: r.rateKind,
          requestedDate: result.requestedDate,
          effectiveDate: result.effectiveDate,
          staleDays: result.staleDays,
          isReference: true,
          fxRateId: r.id,
          provider: r.providerKey,
          warnings: result.warnings,
          externalCalls: result.externalCalls,
        }, 200, cors)
      }
    }
  } catch (e) {
    // Server-side only (never in the response): the bare error message, for
    // ops visibility — never the request body, a JWT, or a user id.
    console.error('[fx-rates] unhandled error:', e instanceof Error ? e.message : String(e))
    return json({ error: 'internal_error' }, 500, cors)
  }
})
