import { execFileSync, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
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
 * Security Gate 5S.7c.1d — a fresh, cryptographically random token generated
 * once per test run (never hardcoded, never reused across runs). Passed to
 * both `fx-rates` and `fxmockprovider-localtest` via the same --env-file, so
 * the mock only ever answers a request that carries this exact run's value —
 * see fxmockprovider-localtest/index.ts's own fail-closed gate. Never logged
 * by any caller of this function.
 */
export function generateEphemeralToken(): string {
  return randomBytes(32).toString('hex') // 64 hex chars — 256 bits of entropy
}

/**
 * `supabase functions serve` runs functions inside their own Docker
 * container — a plain `spawn(..., {env})` passthrough only reaches the CLI's
 * own process, never the container, so custom env vars would silently never
 * arrive. `--env-file` is the real, documented flag for this. The file is
 * written fresh into an OS temp directory and always removed by the caller
 * once the process is done with it.
 */
export function writeTempEnvFile(vars: Record<string, string>): { path: string; cleanup: () => void } {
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
export function removeStaleContainer(): void {
  try {
    execFileSync('docker', ['rm', '-f', 'supabase_edge_runtime_moneiro-next'], { stdio: 'ignore' })
  } catch {
    // nothing to remove — that's the common case
  }
}

/** No function name given — serves every function under supabase/functions/, i.e. both fx-rates and its local-test-only mock provider. */
export function startFunctionsServe(envFilePath: string, readyTimeoutMs = 30_000): Promise<ChildProcess> {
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
    }, readyTimeoutMs)
  })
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
