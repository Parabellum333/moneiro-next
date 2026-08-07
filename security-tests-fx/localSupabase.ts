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
 * Etapa 10C.4a diagnosed, and this fixes: `supabase db query`'s own
 * `--agent auto` (the default) resolves to `no` in a plain, non-AI-agent
 * shell — confirmed both empirically (stripping AI-agent env markers
 * locally reproduces the exact CI crash byte-for-byte) and independently
 * upstream (supabase/cli#5762). Under `--agent no`, `--output-format json`
 * emits a bare top-level JSON ARRAY of row objects — never the
 * `--agent yes` shape's `{ boundary, rows, warning }` envelope. The old
 * code's `raw.indexOf('{')` + single `JSON.parse` assumed the latter
 * unconditionally, so for the former it parsed only the first row object
 * and then choked on the array's own trailing `]`.
 *
 * The fix passes `--agent no` explicitly (never `auto`) so the shape is
 * deterministic regardless of which shell environment markers happen to be
 * present, and validates that shape strictly instead of assuming it —
 * `--agent yes`'s envelope is intentionally NOT supported here; this
 * helper commits to exactly one contract.
 *
 * A second, independent CLI behavior confirmed empirically while
 * integration-testing this fix (Etapa 10C.4b, real local stack, real
 * callers): `--output-format json` only applies when the statement
 * actually returns a row set. A DML/DDL statement with no `RETURNING`
 * clause (`insert`/`update`/`delete` without one, `grant`, `revoke`,
 * `alter table ... trigger`, etc. — all real, existing dbQueryLocal
 * callers) instead prints the plain-text libpq command tag (`"DELETE 0"`,
 * `"GRANT"`, `"ALTER TABLE"`, ...), completely ignoring `--output-format`
 * — independent of `--agent` (confirmed identical under both `yes` and
 * `no`). That text is a legitimate zero-row success, not a parse failure,
 * so it is recognized narrowly (isPostgresCommandTag) before anything is
 * treated as JSON — never a blanket "non-JSON stdout is fine" escape
 * hatch, which would defeat the fail-closed contract below entirely.
 */
export function parseDbQueryRows(raw: string): Record<string, unknown>[] {
  const trimmed = raw.trim()
  if (trimmed === '') return []
  if (isPostgresCommandTag(trimmed)) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    // Covers invalid JSON, NDJSON/multiple documents, and leading/trailing
    // text alike — all of these are "the whole trimmed string is not one
    // JSON value" as far as a single JSON.parse is concerned, and none of
    // them warrant a different fail-closed path from any other.
    throw new DbQueryOutputError('local db query output was not valid JSON')
  }

  if (!Array.isArray(parsed)) {
    throw new DbQueryOutputError(`local db query output was not a JSON array (got ${describeJsonKind(parsed)})`)
  }

  parsed.forEach((row, index) => {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      throw new DbQueryOutputError(
        `local db query output row ${index} was not a plain JSON object (got ${describeJsonKind(row)})`,
      )
    }
  })

  return parsed as Record<string, unknown>[]
}

// The fixed, stable set of PostgreSQL command tags (libpq `PQcmdStatus`,
// src/include/tcop/cmdtaglist.h) that can plausibly appear from a
// dbQueryLocal caller's own DML/DDL statements. An allowlist of real verbs
// — not just "any uppercase word" — so this can never misclassify a
// pathological non-JSON value as a benign command tag.
const POSTGRES_COMMAND_TAG_VERBS = new Set([
  'INSERT',
  'UPDATE',
  'DELETE',
  'MERGE',
  'SELECT',
  'GRANT',
  'REVOKE',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'ALTER',
  'CREATE',
  'DROP',
  'TRUNCATE',
  'DO',
])

/**
 * A real libpq command tag (`PQcmdStatus`): a known command verb, optionally
 * followed by one all-caps qualifier word (e.g. `ALTER TABLE`) and/or up to
 * two space-separated row/oid counts (e.g. `INSERT 0 1`) — confirmed against
 * this exact CLI version for `INSERT`/`UPDATE`/`DELETE` (with counts),
 * `GRANT`/`REVOKE`/`ALTER TABLE` (without).
 */
function isPostgresCommandTag(trimmed: string): boolean {
  const match = /^([A-Z]+)(?:\s[A-Z]+)?(?:\s\d+){0,2}$/.exec(trimmed)
  return match !== null && POSTGRES_COMMAND_TAG_VERBS.has(match[1]!)
}

/** Structural category only (e.g. "object", "string", "null") — never the value itself. */
function describeJsonKind(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

/** Thrown only by parseDbQueryRows — its message is already sanitized (a shape category, never content) and safe to rethrow as-is. */
class DbQueryOutputError extends Error {}

/** The exact, deterministic argument list for the `--agent no` contract this
 *  helper commits to — extracted so tests can assert on it directly rather
 *  than mocking child_process or scanning source text. Never `--linked`. */
export function buildDbQueryArgs(sqlFilePath: string): string[] {
  return ['supabase', 'db', 'query', '--local', '--agent', 'no', '-f', sqlFilePath, '--output-format', 'json']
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
    const raw = execFileSync('npx', buildDbQueryArgs(file), {
      encoding: 'utf8',
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return parseDbQueryRows(raw)
  } catch (e) {
    if (e instanceof DbQueryOutputError) throw e
    // execFileSync's own error here would otherwise embed the full command
    // line (including this temp file's path) and/or raw stdout/stderr —
    // never surface any of that. Only a numeric exit code, if present, is
    // safe to report.
    const status = (e as NodeJS.ErrnoException & { status?: number }).status
    throw new Error(
      `local db query failed${typeof status === 'number' ? ` (exit code ${status})` : ''} — see the query text in the test, not the raw CLI output`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
