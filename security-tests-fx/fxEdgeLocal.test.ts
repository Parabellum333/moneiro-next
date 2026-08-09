import type { ChildProcess } from 'node:child_process'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import {
  assertLocalOnly,
  dbQueryLocal,
  generateEphemeralToken,
  getLocalSupabaseConfig,
  removeStaleContainer,
  startFunctionsServe,
  writeTempEnvFile,
} from './localSupabase'
import type { LocalConfig } from './localSupabase'

/**
 * Security Gate 5S.7c.1b — real HTTP coverage of the DEPLOYED fx-rates Edge
 * Function entrypoint (supabase/functions/fx-rates/index.ts), served locally
 * via `npx supabase functions serve`. This is the gap 5S.7c.1a found: nothing
 * previously executed index.ts itself — edgeHandler.test.ts only exercises
 * the shared handler with mocked deps, and pgTAP only calls the SQL function
 * directly, never through this HTTP entrypoint.
 *
 * The FX provider is `supabase/functions/fxmockprovider-localtest` — a
 * sibling Edge Function, never deployed (see that file's own header) — NOT a
 * host-side mock server. A Node HTTP server bound to the host's 127.0.0.1
 * turned out to be unreachable from inside the local edge-runtime's Docker
 * container (confirmed empirically while building this suite: requests
 * consistently produced a transport-level outage, zero mock hits, even with
 * FX_LOCAL_TEST_MODE/FX_PROVIDER_BASE_URL verifiably correct in the
 * container's own env). A sibling function IS reachable, through the
 * edge-runtime's own internal loopback listener on port 8081 (also
 * discovered empirically — undocumented, but a literal 127.0.0.1 address).
 * fx-rates' own loopback-only override guard (resolveProviderBaseUrl(), see
 * edgeFunctionParity.test.ts for its static assertions) needs no exception
 * for this — it is still, genuinely, only ever 127.0.0.1.
 *
 * Local-only, twice over: assertLocalOnly() runs before any request, and the
 * mock never leaves the local Docker network — this suite never reaches
 * Frankfurter, Cloudflare, moneiro-dev, or any other external service.
 */

const READY_TIMEOUT_MS = 30_000
const DATE = '2026-07-20' // a fixed past date, never touches "future_date"
const MOCK_PROVIDER_BASE_URL = 'http://127.0.0.1:8081/fxmockprovider-localtest'
// fxmockprovider-localtest treats this reserved ISO 4217 "no currency" code
// as its one and only failure signal — see that function's own header.
const FAIL_QUOTE = 'XXX'
// Etapa 11A — the allowlisted origin for this suite's CORS coverage, same
// convention as security-tests-billing/checkoutPortalEdgeLocal.test.ts.
const ALLOWED_ORIGIN = 'https://app.fx-edge-local-test.example'
const DISALLOWED_ORIGIN = 'https://evil.example.test'

interface FxResponse {
  status: number
  retryAfter: string | null
  headers: Headers
  body: unknown
}

async function callFxRates(apiUrl: string, token: string | null, body: unknown, opts: { origin?: string; method?: string } = {}): Promise<FxResponse> {
  const method = opts.method ?? 'POST'
  const sendsBody = method !== 'OPTIONS' && method !== 'GET'
  // Etapa 10C.6a/b — Connection: close avoids a confirmed, intermittent
  // `UND_ERR_SOCKET` keep-alive race against the local Edge Runtime/Kong.
  // Local test transport only, never production.
  const headers: Record<string, string> = { Connection: 'close' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (opts.origin) headers.Origin = opts.origin
  if (sendsBody) headers['Content-Type'] = 'application/json'
  const res = await fetch(`${apiUrl}/functions/v1/fx-rates`, {
    method,
    headers,
    body: sendsBody ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let parsed: unknown = text
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    // non-JSON body — keep raw text (used by the "no raw error" assertions)
  }
  return { status: res.status, retryAfter: res.headers.get('Retry-After'), headers: res.headers, body: parsed }
}

/** A real provider call always upserts fx_rates on success — its absence for a never-touched pair is independent proof the provider was never reached. */
function fxRateRowCount(base: string, quote: string): number {
  const rows = dbQueryLocal(`select count(*)::int as c from public.fx_rates where base_currency = '${base}' and quote_currency = '${quote}'`)
  return (rows[0]?.c as number | undefined) ?? 0
}

function quotaRequestCount(userId: string): number {
  const rows = dbQueryLocal(`select request_count from public.fx_provider_rate_limits where user_id = '${userId}'`)
  return (rows[0]?.request_count as number | undefined) ?? 0
}

/**
 * Etapa 10C.6b — regression coverage for the Connection: close contract
 * itself, via a mocked global fetch (no Docker/Supabase needed). Captures
 * the REAL options callFxRates passes to fetch, not a source regex.
 */
describe('callFxRates() — Connection: close contract (Etapa 10C.6b)', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  function stubFetchOnce(status = 200) {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const mock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response('{}', { status })
    })
    globalThis.fetch = mock as unknown as typeof fetch
    return calls
  }

  it('sends Connection: close alongside Content-Type/Authorization, and preserves the body', async () => {
    const calls = stubFetchOnce()
    await callFxRates('http://fake.local', 'a-token', { base: 'EUR', quote: 'USD', date: '2026-07-20' })
    expect(calls).toHaveLength(1)
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
    expect(headers['Content-Type']).toBe('application/json')
    expect(headers.Authorization).toBe('Bearer a-token')
    expect(calls[0]!.init.method).toBe('POST')
    expect(calls[0]!.init.body).toBe(JSON.stringify({ base: 'EUR', quote: 'USD', date: '2026-07-20' }))
  })

  it('omits Authorization when no token is given, but still sends Connection: close', async () => {
    const calls = stubFetchOnce()
    await callFxRates('http://fake.local', null, { base: 'EUR', quote: 'USD', date: '2026-07-20' })
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
    expect(headers.Authorization).toBeUndefined()
  })

  it('a rejected fetch (simulated socket close) propagates — never swallowed, never retried', async () => {
    const mock = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    globalThis.fetch = mock as unknown as typeof fetch
    await expect(callFxRates('http://fake.local', 'x', {})).rejects.toThrow('fetch failed')
    expect(mock).toHaveBeenCalledTimes(1) // exactly once — no retry
  })
})

describe('fx-rates Edge Function — real local HTTP (5S.7c.1b)', () => {
  let cfg: LocalConfig
  let functionsProcess: ChildProcess
  let envFile: { path: string; cleanup: () => void }
  let accessToken: string
  let userId: string

  beforeAll(async () => {
    cfg = getLocalSupabaseConfig()
    assertLocalOnly(cfg.apiUrl) // local-only guard — before any request or process spawn
    assertLocalOnly(MOCK_PROVIDER_BASE_URL)

    const email = `fx-edge-local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
    const anon = createClient(cfg.apiUrl, cfg.anonKey)
    const signUp = await anon.auth.signUp({ email, password: 'FxEdgeLocalTest-1!' })
    if (signUp.error) throw signUp.error
    let token = signUp.data.session?.access_token ?? null
    let id = signUp.data.user?.id ?? null
    if (!token) {
      const signIn = await anon.auth.signInWithPassword({ email, password: 'FxEdgeLocalTest-1!' })
      if (signIn.error) throw signIn.error
      token = signIn.data.session.access_token
      id = signIn.data.user.id
    }
    if (!token || !id) throw new Error('could not establish a session for the fx-edge-local test user')
    accessToken = token
    userId = id

    removeStaleContainer() // guarantee a fresh container honoring THIS run's --env-file
    // 5S.7c.1d — a fresh token per run, given to both fx-rates (which sends
    // it) and the mock (which requires it) via the same --env-file. Never
    // logged, never written anywhere but this one temp file.
    const mockToken = generateEphemeralToken()
    envFile = writeTempEnvFile({
      FX_LOCAL_TEST_MODE: '1',
      FX_PROVIDER_BASE_URL: MOCK_PROVIDER_BASE_URL,
      FX_LOCAL_MOCK_TOKEN: mockToken,
      MONEIRO_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    })
    functionsProcess = await startFunctionsServe(envFile.path, READY_TIMEOUT_MS)

    // "Serving functions on" in the log means the HTTP listener is up, but a
    // cold worker can still be mid-way through loading --env-file, and the
    // sibling mock-provider function has its own separate cold start too —
    // confirmed empirically: a pair's very first real lookup right after boot
    // sometimes fails BOTH the preferred source and the blend fallback (a
    // genuine transient cold-start failure, not a code bug — retrying the
    // exact same call moments later always succeeds). A failed attempt also
    // starts a 1-hour cooldown for that (pair, source), so retrying with the
    // SAME pair would just get cooldown-skipped forever, proving nothing —
    // each retry below cycles to a fresh, otherwise-unused pair instead.
    const WARMUP_QUOTES = ['SEK', 'THB', 'ZAR', 'MYR', 'PHP']
    const deadline = Date.now() + READY_TIMEOUT_MS
    for (let i = 0; ; i++) {
      const quote = WARMUP_QUOTES[i % WARMUP_QUOTES.length]!
      const res = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote, date: DATE }).catch(() => null)
      const body = res?.body as { status?: string; rate?: string } | undefined
      if (res?.status === 200 && body?.status === 'ok' && body.rate === '1.234500000000') break
      if (Date.now() > deadline) throw new Error('fx-rates + fxmockprovider-localtest never both became ready in time')
      await new Promise((r) => setTimeout(r, 500))
    }
  }, 60_000)

  afterAll(async () => {
    functionsProcess?.kill()
    removeStaleContainer() // leave a clean slate for whatever runs next
    envFile?.cleanup()
    if (userId) {
      try {
        const admin = createClient(cfg.apiUrl, cfg.serviceRoleKey)
        await admin.auth.admin.deleteUser(userId)
      } catch {
        // best-effort — the final `supabase db reset --local` cleans everything anyway
      }
    }
  }, 20_000)

  it('1. no Authorization header → 401', async () => {
    const res = await callFxRates(cfg.apiUrl, null, { base: 'EUR', quote: 'USD', date: DATE })
    expect(res.status).toBe(401)
  })

  it('2 & 3. a cache miss under the limit calls the provider exactly once and consumes exactly one unit; the next identical request is a cache hit consuming zero', async () => {
    const before = quotaRequestCount(userId)
    expect(fxRateRowCount('EUR', 'GBP')).toBe(0) // sanity: a genuinely fresh pair

    const miss = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote: 'GBP', date: DATE })
    expect(miss.status).toBe(200)
    expect((miss.body as { externalCalls?: number }).externalCalls).toBe(1) // exactly one real provider attempt
    expect(fxRateRowCount('EUR', 'GBP')).toBe(1) // independent proof: the provider really answered and got cached
    expect(quotaRequestCount(userId)).toBe(before + 1) // exactly one quota unit consumed

    const hit = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote: 'GBP', date: DATE })
    expect(hit.status).toBe(200)
    expect((hit.body as { externalCalls?: number }).externalCalls).toBe(0) // no additional provider call
    expect(quotaRequestCount(userId)).toBe(before + 1) // zero additional quota consumed
  })

  it('4. an exhausted quota returns 429 with a positive Retry-After, a generic body, and zero provider calls', async () => {
    dbQueryLocal(
      `insert into public.fx_provider_rate_limits (user_id, window_start, request_count) values ('${userId}', now(), 60)
       on conflict (user_id) do update set window_start = excluded.window_start, request_count = excluded.request_count`,
    )
    expect(fxRateRowCount('EUR', 'PLN')).toBe(0) // a fresh pair — a real call would create this row

    const res = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote: 'PLN', date: DATE })
    expect(res.status).toBe(429)
    expect(res.retryAfter).not.toBeNull()
    expect(Number(res.retryAfter)).toBeGreaterThan(0)
    expect(res.body).toEqual({ error: 'rate_limited' })
    expect(fxRateRowCount('EUR', 'PLN')).toBe(0) // zero provider calls — no row was ever created
  })

  it('5. a real quota-RPC error returns 503, zero provider calls, and no raw SQL/stack/keys in the response', async () => {
    // Reset this user's quota first so 429 (not 503) would be the ONLY other
    // possible outcome — proving the 503 comes from the RPC failure, not from
    // an already-exhausted quota.
    dbQueryLocal(`delete from public.fx_provider_rate_limits where user_id = '${userId}'`)
    dbQueryLocal(`revoke execute on function public.consume_fx_provider_quota(uuid, integer, integer) from service_role`)
    try {
      expect(fxRateRowCount('EUR', 'DKK')).toBe(0)
      const res = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote: 'DKK', date: DATE })
      expect(res.status).toBe(503)
      expect(fxRateRowCount('EUR', 'DKK')).toBe(0) // zero provider calls
      expect(res.body).toEqual({ error: 'rate_limit_unavailable' })
      const bodyText = JSON.stringify(res.body).toLowerCase()
      for (const forbidden of ['select ', 'insert ', 'permission denied', 'postgres', 'password', 'service_role', 'stack', '.sql']) {
        expect(bodyText).not.toContain(forbidden)
      }
    } finally {
      dbQueryLocal(`grant execute on function public.consume_fx_provider_quota(uuid, integer, integer) to service_role`)
    }
  })

  it('6 & 7. a failed provider attempt still consumes one unit, and the subsequent cooldown-skipped retry consumes zero', async () => {
    dbQueryLocal(`delete from public.fx_provider_rate_limits where user_id = '${userId}'`)

    const failed = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote: FAIL_QUOTE, date: DATE })
    expect(failed.status).toBe(200) // missing_rate is still an HTTP 200 — no rate is a valid, non-error outcome
    expect((failed.body as { status?: string }).status).toBe('missing_rate') // the outage propagated, never a fabricated rate
    expect(quotaRequestCount(userId)).toBe(1) // consumed despite the failure, never refunded

    // Same pair immediately again — the cooldown (fx_sync_state) suppresses a
    // second real attempt entirely, so this must consume zero additional quota.
    const retry = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote: FAIL_QUOTE, date: DATE })
    expect((retry.body as { status?: string; externalCalls?: number }).status).toBe('missing_rate')
    expect((retry.body as { externalCalls?: number }).externalCalls).toBe(0) // cooldown-skipped: no new provider attempt
    expect(quotaRequestCount(userId)).toBe(1) // unchanged — the cooldown skip consumed zero
  })

  // Etapa 11A (§ 5 P1-7) — fx-rates is called directly from the browser
  // (src/features/fx/fxService.ts via supabase-js functions.invoke()), same
  // as checkout-create/portal-link, so it needs the same allowlist-based
  // CORS coverage those two already have in
  // security-tests-billing/checkoutPortalEdgeLocal.test.ts. Tests 12/13/14
  // below deliberately reuse the already-cached EUR/GBP pair (a guaranteed
  // cache hit, zero provider calls, zero quota consumed — see 2&3 above) so
  // this coverage never disturbs the quota/cooldown state the tests above
  // depend on.
  it('8. preflight OPTIONS from an approved origin gets a genuine CORS-allow response from our own handler', async () => {
    const res = await callFxRates(cfg.apiUrl, null, undefined, { origin: ALLOWED_ORIGIN, method: 'OPTIONS' })
    expect(res.status).toBe(204)
    // The local Supabase CLI's own Kong gateway unconditionally forces
    // Access-Control-Allow-Origin to '*' on every /functions/v1/* response
    // (same documented artifact as checkoutPortalEdgeLocal.test.ts's own
    // test 1) — Allow-Methods/Allow-Headers are the reliable signal that our
    // own allow branch actually ran.
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS')
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('authorization')
  })

  it('9. preflight OPTIONS from a non-approved origin gets no per-origin CORS-allow headers from our own handler', async () => {
    const res = await callFxRates(cfg.apiUrl, null, undefined, { origin: DISALLOWED_ORIGIN, method: 'OPTIONS' })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Methods')).toBeNull()
    expect(res.headers.get('Access-Control-Allow-Headers')).toBeNull()
  })

  it('10. GET is rejected with 405 by our own method check, regardless of Origin', async () => {
    const res = await callFxRates(cfg.apiUrl, accessToken, undefined, { origin: ALLOWED_ORIGIN, method: 'GET' })
    expect(res.status).toBe(405)
  })

  it('11. a request with no Origin header gets no per-origin CORS headers from our own handler, and still succeeds normally', async () => {
    const res = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote: 'GBP', date: DATE })
    expect(res.status).toBe(200)
    expect((res.body as { externalCalls?: number }).externalCalls).toBe(0) // cache hit, no side effects
    // See test 8's own note — Access-Control-Allow-Origin itself is not
    // asserted here (Kong forces it to '*' locally regardless); Allow-
    // Methods/Allow-Headers are the reliable signal our own code omitted
    // them, exactly as corsHeaders(null) === {} predicts.
    expect(res.headers.get('Access-Control-Allow-Methods')).toBeNull()
    expect(res.headers.get('Access-Control-Allow-Headers')).toBeNull()
  })

  it('12. a successful response to an approved origin carries the CORS headers', async () => {
    const res = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote: 'GBP', date: DATE }, { origin: ALLOWED_ORIGIN })
    expect(res.status).toBe(200)
    expect((res.body as { externalCalls?: number }).externalCalls).toBe(0) // cache hit, no side effects
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS')
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('authorization')
  })

  it('13. an error response generated by our OWN code (400, invalid currency) to an approved origin still carries the CORS headers — CORS is not an auth mechanism', async () => {
    // A missing/malformed Authorization header never reaches this function's
    // own code at all — Supabase's platform gateway (verify_jwt=true, the
    // default here) rejects it first with its own 401 (confirmed directly:
    // sb-error-code: UNAUTHORIZED_NO_AUTH_HEADER/UNAUTHORIZED_INVALID_JWT_FORMAT,
    // no per-origin headers, same as every other verify_jwt=true function —
    // a pre-existing platform characteristic, not something this etapa's fix
    // controls). A genuinely authenticated request that OUR code itself
    // rejects (invalid currency) is what actually proves our own error path.
    const res = await callFxRates(cfg.apiUrl, accessToken, { base: 'XX', quote: 'USD', date: DATE }, { origin: ALLOWED_ORIGIN })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ status: 'invalid', code: 'invalid_currency' })
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS')
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('authorization')
  })

  it('14. a non-approved Origin never weakens or bypasses authentication, and never grants our own per-origin headers either', async () => {
    const unauth = await callFxRates(cfg.apiUrl, null, { base: 'EUR', quote: 'USD', date: DATE }, { origin: DISALLOWED_ORIGIN })
    expect(unauth.status).toBe(401)
    const authed = await callFxRates(cfg.apiUrl, accessToken, { base: 'EUR', quote: 'GBP', date: DATE }, { origin: DISALLOWED_ORIGIN })
    expect(authed.status).toBe(200) // CORS only withholds response headers from the browser — it never blocks server-side processing
    expect((authed.body as { externalCalls?: number }).externalCalls).toBe(0) // cache hit, no side effects
    expect(authed.headers.get('Access-Control-Allow-Methods')).toBeNull()
    expect(authed.headers.get('Access-Control-Allow-Headers')).toBeNull()
  })
})
