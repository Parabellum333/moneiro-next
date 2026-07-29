import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Security Gate 5S.7c.1b — shared local-only helpers for the FX rate-limit
 * suites (security-tests-fx/). Never touches a remote project: every helper
 * either shells out to the official Supabase CLI's own `--local` flag, or is
 * gated by assertLocalOnly() before any network call is made.
 */

export interface LocalConfig {
  apiUrl: string
  anonKey: string
  serviceRoleKey: string
}

export function getLocalSupabaseConfig(): LocalConfig {
  const raw = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    shell: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const parsed = JSON.parse(raw) as Record<string, string>
  const apiUrl = parsed.API_URL
  const anonKey = parsed.ANON_KEY ?? parsed.PUBLISHABLE_KEY
  const serviceRoleKey = parsed.SERVICE_ROLE_KEY
  if (!apiUrl || !anonKey || !serviceRoleKey) {
    throw new Error('Local Supabase status is missing required fields. Run `npx supabase start` first.')
  }
  return { apiUrl, anonKey, serviceRoleKey }
}

/** Hard refusal to ever run against anything but the local stack. Call this FIRST, before any request. */
export function assertLocalOnly(url: string): void {
  const { hostname } = new URL(url)
  const allowed = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  if (!allowed) {
    throw new Error(
      `Refusing to continue: Supabase URL host "${hostname}" is not localhost/127.0.0.1/::1. ` +
        'This suite only ever runs against the local Supabase stack, never a remote project.',
    )
  }
}

/**
 * Executes raw SQL against the LOCAL database only, via the official CLI's
 * own `--local` flag (never a connection string this file constructs itself).
 * Used only for local test fixture setup/teardown (seeding a quota row,
 * temporarily revoking/restoring a grant to force a real RPC error) — never
 * for anything the app itself does at runtime.
 *
 * The SQL is passed via `-f <tempfile>` (a real CLI flag, not guessed) rather
 * than as a `--local <sql>` argument: on Windows, `shell: true` re-tokenizes
 * array arguments through cmd.exe, which mangles quotes/parens in SQL text.
 * A temp file avoids all shell-quoting entirely, and is always removed in a
 * `finally` — nothing temporary is ever left behind.
 */
export function dbQueryLocal(sql: string): Record<string, unknown>[] {
  const dir = mkdtempSync(join(tmpdir(), 'fx-db-query-'))
  const file = join(dir, 'query.sql')
  writeFileSync(file, sql, 'utf8')
  try {
    const raw = execFileSync('npx', ['supabase', 'db', 'query', '--local', '-f', file, '--output-format', 'json'], {
      encoding: 'utf8',
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const jsonStart = raw.indexOf('{')
    if (jsonStart === -1) return []
    const parsed = JSON.parse(raw.slice(jsonStart)) as { rows?: Record<string, unknown>[] }
    return parsed.rows ?? []
  } catch (e) {
    // Deliberately do not surface raw stdout/stderr — never print connection
    // details or secrets on failure.
    throw new Error(`local db query failed (see the query text in the test, not the raw CLI output): ${(e as Error).message.split('\n')[0]}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
