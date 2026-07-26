import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Security Gate 5S.2 — HTTP-level Auth/PostgREST boundary tests against the
 * LOCAL Supabase stack only. This complements pgTAP (which mocks
 * `request.jwt.claims` and never touches real HTTP, GoTrue, or PostgREST's
 * own JWT verification): here every request is a real fetch() against the
 * local REST API, carrying real or deliberately-forged JWTs, so GoTrue/
 * PostgREST's own signature/expiry/claims handling is what's actually
 * exercised — see docs/security.md for the pgTAP-vs-HTTP distinction.
 *
 * Local config (URL, anon key, JWT secret) is fetched at runtime through the
 * official `supabase status -o json` CLI output — never hardcoded, never
 * written to disk, never logged. Negative-case tokens are hand-signed HS256
 * (Node crypto only, no new dependency) using that same local secret; this is
 * explicitly local-only and must never be reused as an app-level verifier.
 */

interface LocalConfig {
  apiUrl: string
  restUrl: string
  anonKey: string
  serviceRoleKey: string
  jwtSecret: string
}

function getLocalSupabaseConfig(): LocalConfig {
  const raw = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    shell: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const parsed = JSON.parse(raw) as Record<string, string>
  const apiUrl = parsed.API_URL
  const restUrl = parsed.REST_URL
  const anonKey = parsed.ANON_KEY ?? parsed.PUBLISHABLE_KEY
  const serviceRoleKey = parsed.SERVICE_ROLE_KEY
  const jwtSecret = parsed.JWT_SECRET
  if (!apiUrl || !restUrl || !anonKey || !serviceRoleKey || !jwtSecret) {
    throw new Error(
      'Local Supabase status is missing required fields. Run `npx supabase start` first.',
    )
  }
  return { apiUrl, restUrl, anonKey, serviceRoleKey, jwtSecret }
}

/** Hard refusal to ever run this suite against anything but the local stack. */
function assertLocalOnly(url: string): void {
  const { hostname } = new URL(url)
  const allowed = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  if (!allowed) {
    throw new Error(
      `Refusing to run auth-boundary tests: Supabase URL host "${hostname}" is not localhost/127.0.0.1. ` +
        'This suite only ever runs against the local Supabase stack, never a remote project.',
    )
  }
}

function base64url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function signHs256(payload: Record<string, unknown>, secret: string): string {
  const header = { alg: 'HS256', typ: 'JWT' }
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`
  const signature = createHmac('sha256', secret).update(signingInput).digest()
  return `${signingInput}.${base64url(signature)}`
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('not a 3-segment JWT')
  return JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as Record<string, unknown>
}

interface RestResult {
  status: number
  ok: boolean
  body: unknown
}

async function restCall(
  cfg: LocalConfig,
  path: string,
  opts: { method?: string; token?: string | null; body?: unknown; prefer?: string } = {},
): Promise<RestResult> {
  const headers: Record<string, string> = {
    apikey: cfg.anonKey,
    'Content-Type': 'application/json',
  }
  // A real anonymous browser request still carries an Authorization header —
  // the anon key itself, which is a validly-signed JWT with role "anon".
  headers.Authorization = `Bearer ${opts.token ?? cfg.anonKey}`
  if (opts.prefer) headers.Prefer = opts.prefer

  const res = await fetch(`${cfg.restUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await res.text()
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    // Non-JSON error body — keep the raw text.
  }
  return { status: res.status, ok: res.ok, body }
}

function rpcCall(cfg: LocalConfig, fn: string, token: string | null) {
  return restCall(cfg, `/rpc/${fn}`, { method: 'POST', token, body: {} })
}

const RUN_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const PASSWORD = 'AuthBoundaryTest-1!'

interface TestUser {
  id: string
  email: string
  accessToken: string
}

describe('local Auth/PostgREST boundary (5S.2)', () => {
  let cfg: LocalConfig
  let adminClient: SupabaseClient
  let userA: TestUser
  let userB: TestUser
  let realClaims: Record<string, unknown>
  const WRONG_SECRET = 'wrong-signing-key-for-negative-test-only-not-a-real-secret'

  beforeAll(async () => {
    cfg = getLocalSupabaseConfig()
    assertLocalOnly(cfg.apiUrl)
    assertLocalOnly(cfg.restUrl)

    adminClient = createClient(cfg.apiUrl, cfg.serviceRoleKey)

    const makeUser = async (label: string): Promise<TestUser> => {
      const email = `auth-boundary-${label}-${RUN_ID}@example.test`
      const anon = createClient(cfg.apiUrl, cfg.anonKey)
      const signUp = await anon.auth.signUp({ email, password: PASSWORD })
      if (signUp.error) throw signUp.error
      let accessToken = signUp.data.session?.access_token ?? null
      let userId = signUp.data.user?.id ?? null
      if (!accessToken) {
        const signIn = await anon.auth.signInWithPassword({ email, password: PASSWORD })
        if (signIn.error) throw signIn.error
        accessToken = signIn.data.session.access_token
        userId = signIn.data.user.id
      }
      if (!accessToken || !userId) throw new Error(`could not establish a session for ${label}`)

      // Bootstrap a complete profile (all 5 fields ensure_personal_setup requires),
      // then create the personal household through the real RPC — exactly the app's
      // own onboarding path, done here via raw REST against real PostgREST.
      const profile = await restCall(cfg, '/profiles', {
        method: 'POST',
        token: accessToken,
        prefer: 'return=representation',
        body: {
          id: userId,
          country_code: 'US',
          fiscal_residence_country_code: 'US',
          locale: 'en-US',
          base_currency: 'USD',
          timezone: 'UTC',
        },
      })
      if (!profile.ok) throw new Error(`profile bootstrap failed for ${label}: ${profile.status} ${JSON.stringify(profile.body)}`)

      const setup = await rpcCall(cfg, 'ensure_personal_setup', accessToken)
      if (!setup.ok) throw new Error(`ensure_personal_setup failed for ${label}: ${setup.status} ${JSON.stringify(setup.body)}`)

      return { id: userId, email, accessToken }
    }

    userA = await makeUser('a')
    userB = await makeUser('b')
    realClaims = decodeJwtPayload(userA.accessToken)
  }, 30000)

  afterAll(async () => {
    // Best-effort cleanup — never let it mask earlier assertion failures.
    for (const u of [userA, userB]) {
      if (!u?.id) continue
      try {
        await adminClient.auth.admin.deleteUser(u.id)
      } catch {
        // Local DB is reset before every real validation run anyway.
      }
    }
  }, 15000)

  it('refuses to target a non-local Supabase URL', () => {
    expect(() => assertLocalOnly('https://ulfiviabgadeeusmyovx.supabase.co')).toThrow(/local Supabase stack/)
    expect(() => assertLocalOnly('http://127.0.0.1:54321')).not.toThrow()
  })

  it('a valid token can read only its own profile', async () => {
    const own = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token: userA.accessToken })
    expect(own.status).toBe(200)
    expect(Array.isArray(own.body)).toBe(true)
    expect((own.body as unknown[]).length).toBe(1)
  })

  describe('A vs B isolation (real HTTP, verified effect — not just an empty response)', () => {
    it("A cannot read B's profile row", async () => {
      const res = await restCall(cfg, `/profiles?id=eq.${userB.id}`, { token: userA.accessToken })
      expect(res.status).toBe(200)
      expect(res.body).toEqual([])
    })

    it("B cannot read A's profile row", async () => {
      const res = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token: userB.accessToken })
      expect(res.status).toBe(200)
      expect(res.body).toEqual([])
    })

    it("A's write to B's profile affects zero rows, and B's row is verified unchanged afterward", async () => {
      const before = await restCall(cfg, `/profiles?id=eq.${userB.id}`, { token: userB.accessToken })
      const beforeRow = (before.body as Array<{ display_name: string | null }>)[0]

      const write = await restCall(cfg, `/profiles?id=eq.${userB.id}`, {
        method: 'PATCH',
        token: userA.accessToken,
        prefer: 'return=representation',
        body: { display_name: 'HACKED-BY-A' },
      })
      expect(write.status).toBe(200)
      expect(write.body).toEqual([]) // zero rows matched/updated

      // Verify the actual effect, read back as B — not just trusting the empty array.
      const after = await restCall(cfg, `/profiles?id=eq.${userB.id}`, { token: userB.accessToken })
      const afterRow = (after.body as Array<{ display_name: string | null }>)[0]
      expect(afterRow?.display_name).toBe(beforeRow?.display_name)
      expect(afterRow?.display_name).not.toBe('HACKED-BY-A')
    })

    it("B's write to A's profile affects zero rows, and A's row is verified unchanged afterward", async () => {
      const before = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token: userA.accessToken })
      const beforeRow = (before.body as Array<{ display_name: string | null }>)[0]

      const write = await restCall(cfg, `/profiles?id=eq.${userA.id}`, {
        method: 'PATCH',
        token: userB.accessToken,
        prefer: 'return=representation',
        body: { display_name: 'HACKED-BY-B' },
      })
      expect(write.status).toBe(200)
      expect(write.body).toEqual([])

      const after = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token: userA.accessToken })
      const afterRow = (after.body as Array<{ display_name: string | null }>)[0]
      expect(afterRow?.display_name).toBe(beforeRow?.display_name)
      expect(afterRow?.display_name).not.toBe('HACKED-BY-B')
    })
  })

  describe('anonymous access', () => {
    it('cannot read the profiles table', async () => {
      const res = await restCall(cfg, '/profiles?select=id', { token: cfg.anonKey })
      expect(res.status).toBe(401)
      expect((res.body as { code?: string }).code).toBe('42501')
    })

    it('cannot execute the protected ensure_personal_setup RPC', async () => {
      const res = await rpcCall(cfg, 'ensure_personal_setup', cfg.anonKey)
      expect(res.status).toBe(401)
      expect((res.body as { code?: string }).code).toBe('42501')
    })
  })

  describe('forged / invalid JWTs', () => {
    it('rejects a structurally valid JWT signed with the wrong key (REST)', async () => {
      const fake = signHs256({ ...realClaims, iat: Math.floor(Date.now() / 1000) }, WRONG_SECRET)
      const res = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token: fake })
      expect(res.status).toBe(401)
      expect(res.body).not.toEqual([])
    })

    it('rejects a structurally valid JWT signed with the wrong key (RPC)', async () => {
      const fake = signHs256({ ...realClaims, iat: Math.floor(Date.now() / 1000) }, WRONG_SECRET)
      const res = await rpcCall(cfg, 'ensure_personal_setup', fake)
      expect(res.status).toBe(401)
    })

    it('rejects an expired token correctly signed with the real local secret (REST)', async () => {
      const expired = signHs256(
        { ...realClaims, iat: Math.floor(Date.now() / 1000) - 7200, exp: Math.floor(Date.now() / 1000) - 3600 },
        cfg.jwtSecret,
      )
      const res = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token: expired })
      expect(res.status).toBe(401)
    })

    it('rejects an expired token correctly signed with the real local secret (RPC)', async () => {
      const expired = signHs256(
        { ...realClaims, iat: Math.floor(Date.now() / 1000) - 7200, exp: Math.floor(Date.now() / 1000) - 3600 },
        cfg.jwtSecret,
      )
      const res = await rpcCall(cfg, 'ensure_personal_setup', expired)
      expect(res.status).toBe(401)
    })

    it('rejects arbitrary non-JWT text', async () => {
      const res = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token: 'this-is-not-a-jwt-at-all' })
      expect(res.status).toBe(401)
    })

    it('rejects a token with missing segments', async () => {
      const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
      const payload = base64url(JSON.stringify({ ...realClaims }))
      const res = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token: `${header}.${payload}` })
      expect(res.status).toBe(401)
    })

    it('rejects a token with an invalid base64/JSON payload segment', async () => {
      const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
      const res = await restCall(cfg, `/profiles?id=eq.${userA.id}`, {
        token: `${header}.not-valid-base64-or-json!!!.deadbeef`,
      })
      expect(res.status).toBe(401)
    })
  })

  describe('correctly-signed tokens missing required claims — real observed behavior', () => {
    it('a token signed with the real secret but no `sub` gets no access to any user\'s data (REST)', async () => {
      const noSub = { ...realClaims }
      delete noSub.sub
      const token = signHs256(
        { ...noSub, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 },
        cfg.jwtSecret,
      )
      const res = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token })
      // auth.uid() reads `sub`; with it absent, auth.uid() is NULL and the
      // `id = auth.uid()` policy can never match — PostgREST itself accepts
      // the (validly signed, unexpired, role-bearing) request, the query
      // just returns zero rows. Documented here as the real observed
      // behavior, not assumed.
      expect(res.status).toBe(200)
      expect(res.body).toEqual([])
    })

    it('a token signed with the real secret but no `sub` cannot run the authenticated RPC', async () => {
      const noSub = { ...realClaims }
      delete noSub.sub
      const token = signHs256(
        { ...noSub, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 },
        cfg.jwtSecret,
      )
      const res = await rpcCall(cfg, 'ensure_personal_setup', token)
      // Observed real behavior: PostgREST accepts the (validly signed,
      // role-bearing) request and runs the function as `authenticated`, but
      // the function's own `auth.uid() is null` guard raises — surfaced as
      // 400 with Postgres error code P0001, not 401.
      expect(res.status).toBe(400)
      expect((res.body as { code?: string }).code).toBe('P0001')
    })

    it('a token signed with the real secret but no `role` does not get authenticated-level access (REST)', async () => {
      const noRole = { ...realClaims }
      delete noRole.role
      const token = signHs256(
        { ...noRole, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 },
        cfg.jwtSecret,
      )
      const res = await restCall(cfg, `/profiles?id=eq.${userA.id}`, { token })
      // Observed real behavior (not assumed): PostgREST falls back to the
      // configured anon Postgres role when `role` is absent from the claims,
      // and `profiles` has zero grants to anon — so this is a 401 with a
      // permission-denied error, never A's own row.
      expect(res.status).toBe(401)
      expect((res.body as { code?: string }).code).toBe('42501')
    })
  })
})
