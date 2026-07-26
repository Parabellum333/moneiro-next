import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Security Gate 5S.3c — proves Supabase Auth on the REAL `moneiro-dev` remote
 * project rejects Auth requests that lack a valid Cloudflare Turnstile
 * captchaToken, at the server, before any credential check runs. The real
 * positive path (a real Turnstile widget solve → accepted login/password
 * recovery) was already demonstrated manually (see docs/security.md) — this
 * suite only ever exercises the REJECTION path, never a real token.
 *
 * Isolation, by construction, not just convention:
 *   - Lives in `security-tests-remote/`, a directory `vitest.security.config.ts`
 *     (5S.2, `security-tests/**`) and the root `vitest.config.ts` (`npm run
 *     test`, `src/**`) do not glob — this file cannot run via `npm run test`
 *     or `npm run test:security:auth-boundary` even by accident.
 *   - Its own dedicated config (`vitest.security.captcha-remote.config.ts`)
 *     and script (`npm run test:security:captcha-remote-boundary`) are the
 *     only way to run it.
 *   - Refuses to run at all (throws before any request) unless every guard
 *     below passes — see `assertGuarded()`.
 *
 * What this suite does NOT do (all deliberate):
 *   - No service_role key, no Supabase Management API token, no user
 *     password/account of a real person, no Turnstile secret key — only the
 *     already-configured publishable/anon key and project URL are read (from
 *     `.env.local`, never printed, never modified, never re-written).
 *   - No real Cloudflare Turnstile token is ever produced or automated —
 *     the positive (accepted) path was already proven manually.
 *   - No load test / brute force: exactly 6 real HTTP requests total (2 per
 *     flow × 3 flows: sign-in, sign-up, forgot-password).
 *   - Every email is unique, generated in-memory, on the RFC 2606 reserved
 *     `example.test` domain — never a real inbox, never tied to a person.
 *   - The password is a random, in-memory-only string — logged nowhere.
 */

const REQUIRED_PROJECT_REF = 'ulfiviabgadeeusmyovx'
const REQUIRED_HOST = `${REQUIRED_PROJECT_REF}.supabase.co`
const OPT_IN_VAR = 'ALLOW_MONEIRO_DEV_REMOTE_CAPTCHA_TEST'

/**
 * Reads `.env.local` directly (Vitest, unlike Vite's dev/build server, never
 * loads it automatically) purely to obtain the already-configured project
 * URL and publishable key for making real requests. Never logs, never
 * modifies, never re-writes the file.
 */
function readDotEnvLocal(): Map<string, string> {
  const path = resolve(import.meta.dirname, '..', '.env.local')
  if (!existsSync(path)) {
    throw new Error('.env.local not found — this suite reads the already-configured Supabase URL/key from it.')
  }
  const out = new Map<string, string>()
  for (const rawLine of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    out.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim())
  }
  return out
}

/** Hostname must be EXACTLY the moneiro-dev project — no other project, no saveflow, no production. */
function assertMoneiroDevHost(url: string): void {
  let hostname: string
  try {
    hostname = new URL(url).hostname
  } catch {
    throw new Error('VITE_SUPABASE_URL (from .env.local) is not a valid URL.')
  }
  if (hostname !== REQUIRED_HOST) {
    throw new Error(
      `Refusing to run: Supabase host "${hostname}" is not the moneiro-dev project (${REQUIRED_HOST}). ` +
        'This suite only ever targets moneiro-dev.',
    )
  }
}

/** Every guard must pass before a single network request is made. */
function assertGuarded(): { url: string; publishableKey: string } {
  if (process.env[OPT_IN_VAR] !== 'true') {
    throw new Error(
      `Refusing to run: set ${OPT_IN_VAR}=true to explicitly opt in to hitting the real moneiro-dev ` +
        'remote project. This is not an accident-proof default — it must be a deliberate choice every run.',
    )
  }
  const env = readDotEnvLocal()
  const url = env.get('VITE_SUPABASE_URL')
  const publishableKey = env.get('VITE_SUPABASE_PUBLISHABLE_KEY')
  if (!url || !publishableKey) {
    throw new Error('.env.local is missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY.')
  }
  assertMoneiroDevHost(url)
  return { url, publishableKey }
}

function uniqueTestEmail(label: string): string {
  // example.test — RFC 2606 reserved, never a deliverable inbox, never a real person.
  return `moneiro-dev-remote-captcha-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}@example.test`
}

function randomPassword(): string {
  // In-memory only for the lifetime of this process — never logged, never written anywhere.
  return `RemoteCaptchaBoundary-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}!Aa1`
}

const MALFORMED_TOKEN = 'not-a-real-turnstile-token-xyz'

describe('moneiro-dev remote — CAPTCHA server-side enforcement (5S.3c)', () => {
  let client: SupabaseClient

  beforeAll(() => {
    const { url, publishableKey } = assertGuarded()
    client = createClient(url, publishableKey, {
      auth: {
        // No local trace of this client's activity, ever — every call in
        // this suite is expected to be rejected, so no session should ever
        // form, but these stay off regardless (defense in depth).
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  })

  it('refuses anything but the exact moneiro-dev host', () => {
    expect(() => assertMoneiroDevHost(`https://${REQUIRED_HOST}`)).not.toThrow()
    expect(() => assertMoneiroDevHost('https://saveflow.supabase.co')).toThrow(/moneiro-dev/)
    expect(() => assertMoneiroDevHost('https://production.supabase.co')).toThrow(/moneiro-dev/)
    expect(() => assertMoneiroDevHost('https://some-other-project.supabase.co')).toThrow(/moneiro-dev/)
  })

  describe('sign-in — CAPTCHA gate runs before any credential check', () => {
    it('rejects with no captchaToken (never "invalid credentials")', async () => {
      const email = uniqueTestEmail('signin-no-token')
      const { error } = await client.auth.signInWithPassword({ email, password: randomPassword() })
      expect(error).toBeTruthy()
      expect(error?.code).toBe('captcha_failed')
      expect(error?.code).not.toBe('invalid_credentials')
    })

    it('rejects with a malformed captchaToken (never "invalid credentials")', async () => {
      const email = uniqueTestEmail('signin-bad-token')
      const { error } = await client.auth.signInWithPassword({
        email,
        password: randomPassword(),
        options: { captchaToken: MALFORMED_TOKEN },
      })
      expect(error).toBeTruthy()
      expect(error?.code).toBe('captcha_failed')
      expect(error?.code).not.toBe('invalid_credentials')
    })
  })

  describe('sign-up — CAPTCHA gate runs before a user is ever created', () => {
    // No service_role/admin key is available to this suite (deliberately), so
    // "no user was created" is not re-verified with a second admin call — it
    // is guaranteed structurally: GoTrue validates captchaToken before it
    // ever touches auth.users, so a captcha_failed response (asserted below)
    // is itself the proof no row was written. See docs/security.md (5S.3b)
    // for the same reasoning proven against the local stack, where an admin
    // check WAS available and confirmed this exact behavior.
    it('rejects with no captchaToken', async () => {
      const email = uniqueTestEmail('signup-no-token')
      const { error } = await client.auth.signUp({ email, password: randomPassword() })
      expect(error).toBeTruthy()
      expect(error?.code).toBe('captcha_failed')
    })

    it('rejects with a malformed captchaToken', async () => {
      const email = uniqueTestEmail('signup-bad-token')
      const { error } = await client.auth.signUp({
        email,
        password: randomPassword(),
        options: { captchaToken: MALFORMED_TOKEN },
      })
      expect(error).toBeTruthy()
      expect(error?.code).toBe('captcha_failed')
    })
  })

  describe('forgot password — CAPTCHA gate runs before any email is sent', () => {
    // Same reasoning as sign-up: a captcha_failed rejection happens before
    // GoTrue's mailer is ever invoked — no email is sent to reject.
    it('rejects with no captchaToken', async () => {
      const email = uniqueTestEmail('forgot-no-token')
      const { error } = await client.auth.resetPasswordForEmail(email)
      expect(error).toBeTruthy()
      expect(error?.code).toBe('captcha_failed')
    })

    it('rejects with a malformed captchaToken', async () => {
      const email = uniqueTestEmail('forgot-bad-token')
      const { error } = await client.auth.resetPasswordForEmail(email, { captchaToken: MALFORMED_TOKEN })
      expect(error).toBeTruthy()
      expect(error?.code).toBe('captcha_failed')
    })
  })

  afterAll(() => {
    // Nothing to clean up: every call above was rejected server-side before
    // any user/session/profile could be created, and this client never
    // persisted a session locally (persistSession: false).
  })
})
