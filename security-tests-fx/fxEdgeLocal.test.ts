import { execFileSync, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { assertLocalOnly, dbQueryLocal, getLocalSupabaseConfig } from './localSupabase'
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

/**
 * `supabase functions serve` runs the function inside its own Docker
 * container — a plain `spawn(..., {env})` passthrough only reaches the CLI's
 * own process, never the container, so FX_LOCAL_TEST_MODE / FX_PROVIDER_BASE_URL
 * would silently never arrive. `--env-file` is the real, documented flag for
 * this. The file is written fresh into an OS temp directory and always
 * removed by the caller once the process is done with it.
 */
function writeTempEnvFile(vars: Record<string, string>): { path: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'fx-edge-local-env-'))
  const path = join(dir, '.env')
  writeFileSync(path, Object.entries(vars).map(([k, v]) => `${k}=${v}`).join('\n'), 'utf8')
  return { path, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

/**
 * `supabase functions serve` manages a fixed-named Docker container
 * (`supabase_edge_runtime_moneiro-next`). A prior run that didn't shut down
 * cleanly (a crashed test, an interrupted debug session) leaves that name
 * taken, and the next `serve` then either fails outright ("Conflict... name
 * already in use") or — worse — silently attaches to the STALE container
 * instead of creating a fresh one honoring the new --env-file. Force-removing
 * it first guarantees a fresh start.
 */
function removeStaleContainer(): void {
  try {
    execFileSync('docker', ['rm', '-f', 'supabase_edge_runtime_moneiro-next'], { stdio: 'ignore' })
  } catch {
    // nothing to remove — that's the common case
  }
}

/** No function name given — serves every function under supabase/functions/, i.e. both fx-rates and its local-test-only mock provider. */
function startFunctionsServe(envFilePath: string): Promise<ChildProcess> {
  return new Promise((resolveReady, reject) => {
    const child = spawn('npx', ['supabase', 'functions', 'serve', '--env-file', envFilePath], {
      shell: true,
      env: process.env,
    })
    let ready = false
    let output = ''
    const onData = (d: Buffer) => {
      output += d.toString()
      if (!ready && /Serving functions on/.test(output)) {
        ready = true
        resolveReady(child)
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.on('exit', (code) => {
      if (!ready) reject(new Error(`supabase functions serve exited before becoming ready (code ${code})`))
    })
    setTimeout(() => {
      if (!ready) reject(new Error('supabase functions serve did not become ready in time'))
    }, READY_TIMEOUT_MS)
  })
}

interface FxResponse {
  status: number
  retryAfter: string | null
  body: unknown
}

async function callFxRates(apiUrl: string, token: string | null, body: unknown): Promise<FxResponse> {
  const res = await fetch(`${apiUrl}/functions/v1/fx-rates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let parsed: unknown = text
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    // non-JSON body — keep raw text (used by the "no raw error" assertions)
  }
  return { status: res.status, retryAfter: res.headers.get('Retry-After'), body: parsed }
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
    envFile = writeTempEnvFile({
      FX_LOCAL_TEST_MODE: '1',
      FX_PROVIDER_BASE_URL: MOCK_PROVIDER_BASE_URL,
    })
    functionsProcess = await startFunctionsServe(envFile.path)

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
})
