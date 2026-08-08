import type { ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertLocalOnly,
  generateEphemeralToken,
  getLocalSupabaseConfig,
  removeStaleContainer,
  startFunctionsServe,
  writeTempEnvFile,
} from './localSupabase'
import type { LocalConfig } from './localSupabase'

/**
 * Security Gate 5S.7c.1d — direct proof that `fxmockprovider-localtest`
 * fails closed. The 5S.7c.1c audit found it had zero runtime defense of its
 * own: `supabase functions deploy` (bare, no function name) deploys every
 * function under supabase/functions/, and this one carries
 * `verify_jwt = false` (it must, to be reachable by fx-rates' own
 * unauthenticated server-to-server fetch) — so an accidental bare deploy
 * would have made it a public, unauthenticated endpoint.
 *
 * This suite hits the mock DIRECTLY through Kong's external route
 * (`<apiUrl>/functions/v1/fxmockprovider-localtest/...`) — the same path a
 * real internet client would use against an accidentally deployed function —
 * never through fx-rates, to prove the mock's own gate holds independent of
 * anything fx-rates does. Three separate local boots are used because the
 * gate's first two conditions (FX_LOCAL_TEST_MODE, FX_LOCAL_MOCK_TOKEN) are
 * fixed at container-boot time, not per-request:
 *   - "configured": the normal case (flag set, a real ephemeral token) —
 *     used to test the per-REQUEST conditions (missing/wrong header, and a
 *     genuinely correct one);
 *   - "no flag": FX_LOCAL_TEST_MODE never set at all;
 *   - "short token": FX_LOCAL_TEST_MODE=1 but FX_LOCAL_MOCK_TOKEN too short
 *     to pass the length check — proves that gate is a real length check,
 *     not just "any truthy value passes".
 *
 * Local-only: assertLocalOnly() runs first; every token is generated fresh
 * in-process and never logged; nothing here ever reaches Frankfurter,
 * Cloudflare, moneiro-dev, saveflow, or production.
 */

const READY_TIMEOUT_MS = 30_000
const TOKEN_HEADER = 'x-moneiro-local-fx-token'
const MOCK_RATE_PATH = '/functions/v1/fxmockprovider-localtest/rate/EUR/USD?date=2026-07-20'
const MOCK_FAIL_PATH = '/functions/v1/fxmockprovider-localtest/rate/EUR/XXX?date=2026-07-20'

interface Boot {
  process: ChildProcess
  envFile: { path: string; cleanup: () => void }
}

/**
 * `docker rm -f` followed immediately by a new `functions serve` can race
 * Docker's own container/network teardown when many boots happen in quick
 * succession across this file's tests (observed directly while building this
 * suite: an otherwise-passing scenario intermittently timed out waiting for
 * "Serving functions on"). One retry, with a short settle delay after
 * removal, absorbs that without weakening what's actually being asserted —
 * the retried boot still goes through the exact same removeStaleContainer +
 * --env-file + readiness-wait path as a first attempt.
 */
async function bootMock(vars: Record<string, string>): Promise<Boot> {
  for (let attempt = 1; ; attempt++) {
    removeStaleContainer()
    if (attempt > 1) await new Promise((r) => setTimeout(r, 2000))
    const envFile = writeTempEnvFile(vars)
    try {
      const process_ = await startFunctionsServe(envFile.path, READY_TIMEOUT_MS)
      return { process: process_, envFile }
    } catch (e) {
      envFile.cleanup()
      removeStaleContainer()
      if (attempt >= 2) throw e
    }
  }
}

function stopMock(boot: Boot | null): void {
  boot?.process.kill()
  removeStaleContainer()
  boot?.envFile.cleanup()
}

/** Polls until Kong actually routes to the function (any HTTP response, not a connection failure) — readiness, independent of what status code comes back. */
async function waitUntilReachable(url: string, timeoutMs: number): Promise<void> {
  // Etapa 10C.6a/b — Connection: close avoids a confirmed, intermittent
  // `UND_ERR_SOCKET` keep-alive race against the local Edge Runtime/Kong,
  // and keeps this readiness probe's own connection out of the pool later
  // calls might otherwise reuse. Local test transport only.
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const ok = await fetch(url, { headers: { Connection: 'close' } }).then(
      () => true,
      () => false,
    )
    if (ok) return
    if (Date.now() > deadline) throw new Error(`${url} never became reachable in time`)
    await new Promise((r) => setTimeout(r, 300))
  }
}

async function callMock(apiUrl: string, path: string, headers?: Record<string, string>): Promise<{ status: number; text: string }> {
  // Etapa 10C.6a/b — see waitUntilReachable's own comment above.
  const res = await fetch(`${apiUrl}${path}`, { headers: { ...headers, Connection: 'close' } })
  return { status: res.status, text: await res.text() }
}

/**
 * Etapa 10C.6b — regression coverage for the Connection: close contract
 * itself, via a mocked global fetch (no Docker/Supabase needed). Captures
 * the REAL options each helper passes to fetch, not a source regex.
 */
describe('waitUntilReachable()/callMock() — Connection: close contract (Etapa 10C.6b)', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  function stubFetchOnce(status = 200) {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = []
    const mock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return new Response('ok', { status })
    })
    globalThis.fetch = mock as unknown as typeof fetch
    return calls
  }

  it('waitUntilReachable sends Connection: close', async () => {
    const calls = stubFetchOnce()
    await waitUntilReachable('http://fake.local/probe', 5_000)
    expect(calls).toHaveLength(1)
    const headers = calls[0]!.init!.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
  })

  it('callMock sends Connection: close alongside any caller-supplied headers', async () => {
    const calls = stubFetchOnce()
    await callMock('http://fake.local', '/path', { 'x-mock-token': 'abc' })
    expect(calls).toHaveLength(1)
    const headers = calls[0]!.init!.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
    expect(headers['x-mock-token']).toBe('abc')
  })

  it('callMock still sends Connection: close when called with no extra headers at all', async () => {
    const calls = stubFetchOnce()
    await callMock('http://fake.local', '/path')
    const headers = calls[0]!.init!.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
  })

  it('callMock: a rejected fetch (simulated socket close) propagates — never swallowed, never retried', async () => {
    const mock = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    globalThis.fetch = mock as unknown as typeof fetch
    await expect(callMock('http://fake.local', '/path')).rejects.toThrow('fetch failed')
    expect(mock).toHaveBeenCalledTimes(1) // exactly once — no retry
  })
})

describe('fxmockprovider-localtest — fail-closed gate (5S.7c.1d)', () => {
  let cfg: LocalConfig
  let boot: Boot | null = null

  afterEach(() => {
    stopMock(boot)
    boot = null
  })

  afterAll(() => {
    stopMock(boot)
    boot = null
  })

  it('setup: local-only guard', () => {
    cfg = getLocalSupabaseConfig()
    assertLocalOnly(cfg.apiUrl)
  })

  describe('configured (FX_LOCAL_TEST_MODE=1, a real ephemeral token)', () => {
    let realToken: string

    const start = async () => {
      realToken = generateEphemeralToken()
      boot = await bootMock({ FX_LOCAL_TEST_MODE: '1', FX_LOCAL_MOCK_TOKEN: realToken })
      await waitUntilReachable(`${cfg.apiUrl}${MOCK_RATE_PATH}`, READY_TIMEOUT_MS)
    }

    it('no token header at all → 404, generic body', async () => {
      await start()
      const res = await callMock(cfg.apiUrl, MOCK_RATE_PATH)
      expect(res.status).toBe(404)
      expect(JSON.parse(res.text)).toEqual({ status: 404, message: 'not found' })
    }, 75_000)

    it('a wrong (but plausible-length) token header → 404', async () => {
      await start()
      const wrongToken = generateEphemeralToken() // same shape, genuinely different value
      const res = await callMock(cfg.apiUrl, MOCK_RATE_PATH, { [TOKEN_HEADER]: wrongToken })
      expect(res.status).toBe(404)
    }, 75_000)

    it('the correct token header → the mock actually answers (200, Frankfurter-shaped)', async () => {
      await start()
      const res = await callMock(cfg.apiUrl, MOCK_RATE_PATH, { [TOKEN_HEADER]: realToken })
      expect(res.status).toBe(200)
      const body = JSON.parse(res.text) as { base: string; quote: string; rate: number }
      expect(body).toEqual({ date: '2026-07-20', base: 'EUR', quote: 'USD', rate: 1.2345 })
    }, 75_000)

    it('the correct token header against the reserved failure pair → 500 (full logic only runs post-gate)', async () => {
      await start()
      const res = await callMock(cfg.apiUrl, MOCK_FAIL_PATH, { [TOKEN_HEADER]: realToken })
      expect(res.status).toBe(500)
    }, 75_000)

    it('the token never appears anywhere in the response (body or headers)', async () => {
      await start()
      const res = await fetch(`${cfg.apiUrl}${MOCK_RATE_PATH}`, { headers: { [TOKEN_HEADER]: realToken, Connection: 'close' } })
      const text = await res.text()
      expect(text).not.toContain(realToken)
      for (const [, value] of res.headers.entries()) expect(value).not.toContain(realToken)
    }, 75_000)

    it('the client cannot supply the token via query string instead of the header', async () => {
      await start()
      const res = await callMock(cfg.apiUrl, `${MOCK_RATE_PATH}&token=${realToken}`)
      expect(res.status).toBe(404) // the gate only ever reads the header — a query param is silently ignored, never accepted as an alternative
    }, 75_000)
  })

  describe('misconfigured boots (server-side gate conditions)', () => {
    it('FX_LOCAL_TEST_MODE never set → 404 even with a token that would otherwise be valid', async () => {
      const token = generateEphemeralToken()
      boot = await bootMock({ FX_LOCAL_MOCK_TOKEN: token }) // no FX_LOCAL_TEST_MODE at all
      await waitUntilReachable(`${cfg.apiUrl}${MOCK_RATE_PATH}`, READY_TIMEOUT_MS)
      const res = await callMock(cfg.apiUrl, MOCK_RATE_PATH, { [TOKEN_HEADER]: token })
      expect(res.status).toBe(404)
    }, 75_000)

    it('FX_LOCAL_MOCK_TOKEN too short → 404 even sending that exact (short) value as the header', async () => {
      const shortToken = randomBytes(6).toString('hex') // 12 chars — well under the mock's own minimum
      boot = await bootMock({ FX_LOCAL_TEST_MODE: '1', FX_LOCAL_MOCK_TOKEN: shortToken })
      await waitUntilReachable(`${cfg.apiUrl}${MOCK_RATE_PATH}`, READY_TIMEOUT_MS)
      const res = await callMock(cfg.apiUrl, MOCK_RATE_PATH, { [TOKEN_HEADER]: shortToken })
      expect(res.status).toBe(404) // proves this is a real length check, not "any truthy value passes"
    }, 75_000)

    it('FX_LOCAL_MOCK_TOKEN entirely absent (flag set, no token at all) → 404 for any header value', async () => {
      boot = await bootMock({ FX_LOCAL_TEST_MODE: '1' })
      await waitUntilReachable(`${cfg.apiUrl}${MOCK_RATE_PATH}`, READY_TIMEOUT_MS)
      const res = await callMock(cfg.apiUrl, MOCK_RATE_PATH, { [TOKEN_HEADER]: generateEphemeralToken() })
      expect(res.status).toBe(404)
    }, 75_000)
  })
})
