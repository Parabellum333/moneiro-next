import type { ChildProcess } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  assertLocalOnly,
  dbQueryLocal,
  getLocalSupabaseConfig,
  removeStaleContainer,
  startFunctionsServe,
  writeTempEnvFile,
} from '../security-tests-fx/localSupabase'
import type { LocalConfig } from '../security-tests-fx/localSupabase'

/**
 * Etapa 7C.1b — real local HTTP coverage of the DEPLOYED export-household
 * Edge Function (supabase/functions/export-household/index.ts), served
 * locally via `npx supabase functions serve`, mirroring 6B.2's own
 * checkoutPortalEdgeLocal.test.ts. This is the one thing no mocked unit
 * test can prove: that a REAL PostgREST-backed, multi-page (1,501-row,
 * PAGE_SIZE=500) export actually round-trips every row exactly once
 * through real keyset pagination, and that RLS actually isolates two real
 * households from each other over real HTTP — not just what
 * exportHandler.test.ts's scripted mocks were told to return.
 * assertLocalOnly() runs before any request.
 */

const READY_TIMEOUT_MS = 30_000
const ALLOWED_ORIGIN = 'https://app.moneiro-edge-local-test.example'
const PASSWORD = 'ExportEdgeLocalTest-1!'
/** PAGE_SIZE (exportHandler.ts) is 500 — this real dataset exercises 3 full pages + 1 short page, the exact shape exportHandler.test.ts's own mocked "1,501 rows" scenario covers, now proven for real. */
const HOUSEHOLD_A_TRANSACTION_COUNT = 1501

interface HttpResponse {
  status: number
  headers: Headers
  bodyBytes: Uint8Array | null
  bodyJson: unknown
}

async function callExport(apiUrl: string, opts: { token?: string | null; origin?: string } = {}): Promise<HttpResponse> {
  // Etapa 10C.6a/b — Connection: close avoids a confirmed, intermittent
  // `UND_ERR_SOCKET` keep-alive race against the local Edge Runtime/Kong.
  // Local test transport only, never production.
  const headers: Record<string, string> = { Connection: 'close' }
  if (opts.token !== null) headers.Authorization = `Bearer ${opts.token ?? ''}`
  if (opts.origin) headers.Origin = opts.origin
  const res = await fetch(`${apiUrl}/functions/v1/export-household`, { method: 'POST', headers })
  const contentType = res.headers.get('content-type') ?? ''
  if (contentType.includes('json')) {
    return { status: res.status, headers: res.headers, bodyBytes: null, bodyJson: await res.json() }
  }
  const bodyBytes = new Uint8Array(await res.arrayBuffer())
  return { status: res.status, headers: res.headers, bodyBytes, bodyJson: null }
}

/**
 * A minimal, independent local-header ZIP reader — same approach
 * zip.test.ts uses for its own round-trip proof (that file's version was,
 * during 7C.1 implementation, separately cross-checked by opening a real
 * generated archive with Windows' own System.IO.Compression.ZipFile —
 * unrelated code, real independent validation, see docs/security.md
 * § 5S.10a). Reused here rather than re-invented, since it's already been
 * proven correct against a real .NET reader.
 */
function readZipEntries(zip: Uint8Array): Map<string, string> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const out = new Map<string, string>()
  let offset = 0
  while (offset < zip.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break
    const compSize = view.getUint32(offset + 18, true)
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)
    const nameStart = offset + 30
    const name = new TextDecoder().decode(zip.subarray(nameStart, nameStart + nameLen))
    const dataStart = nameStart + nameLen + extraLen
    out.set(name, new TextDecoder().decode(zip.subarray(dataStart, dataStart + compSize)))
    offset = dataStart + compSize
  }
  return out
}

async function createRealUser(admin: ReturnType<typeof createClient>, anon: ReturnType<typeof createClient>): Promise<{ id: string; token: string }> {
  const email = `export-edge-local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
  const signUp = await anon.auth.signUp({ email, password: PASSWORD })
  if (signUp.error) throw signUp.error
  let token = signUp.data.session?.access_token ?? null
  let id = signUp.data.user?.id ?? null
  if (!token) {
    const signIn = await anon.auth.signInWithPassword({ email, password: PASSWORD })
    if (signIn.error) throw signIn.error
    token = signIn.data.session.access_token
    id = signIn.data.user.id
  }
  if (!token || !id) throw new Error('could not establish a session for an export-edge-local test user')
  return { id, token }
}

/**
 * Same convention as checkoutPortalEdgeLocal.test.ts's own createHousehold:
 * household_members_bootstrap_check only allows a self, owner-role insert
 * from an authenticated session — disabled around this direct-SQL seed.
 */
function createHousehold(ownerId: string): string {
  const rows = dbQueryLocal(`insert into public.households (created_by, base_currency) values ('${ownerId}', 'RON') returning id`)
  const householdId = rows[0]!.id as string
  dbQueryLocal('alter table public.household_members disable trigger household_members_bootstrap_check')
  try {
    dbQueryLocal(`insert into public.household_members (household_id, user_id, role) values ('${householdId}', '${ownerId}', 'owner')`)
  } finally {
    dbQueryLocal('alter table public.household_members enable trigger household_members_bootstrap_check')
  }
  return householdId
}

/**
 * Etapa 10C.6b — regression coverage for the Connection: close contract
 * itself, via a mocked global fetch (no Docker/Supabase needed). Captures
 * the REAL options callExport passes to fetch, not a source regex.
 */
describe('callExport() — Connection: close contract (Etapa 10C.6b)', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  function stubFetchOnce(status = 200) {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const mock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response('{}', { status, headers: { 'Content-Type': 'application/json' } })
    })
    globalThis.fetch = mock as unknown as typeof fetch
    return calls
  }

  it('sends Connection: close alongside the expected Authorization/Origin headers', async () => {
    const calls = stubFetchOnce()
    await callExport('http://fake.local', { token: 'a-token', origin: 'https://app.example.test' })
    expect(calls).toHaveLength(1)
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Connection).toBe('close')
    expect(headers.Authorization).toBe('Bearer a-token')
    expect(headers.Origin).toBe('https://app.example.test')
    expect(calls[0]!.init.method).toBe('POST')
  })

  it('a rejected fetch (simulated socket close) propagates — never swallowed, never retried', async () => {
    const mock = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    globalThis.fetch = mock as unknown as typeof fetch
    await expect(callExport('http://fake.local', { token: 'x' })).rejects.toThrow('fetch failed')
    expect(mock).toHaveBeenCalledTimes(1) // exactly once — no retry
  })
})

describe('export-household Edge Function — real local HTTP, multi-page (Etapa 7C.1b)', () => {
  let cfg: LocalConfig
  let functionsProcess: ChildProcess
  let envFile: { path: string; cleanup: () => void }
  let ownerA: { id: string; token: string }
  let ownerB: { id: string; token: string }
  let householdA: string
  let householdB: string
  const createdUserIds: string[] = []

  beforeAll(async () => {
    cfg = getLocalSupabaseConfig()
    assertLocalOnly(cfg.apiUrl)

    const admin = createClient(cfg.apiUrl, cfg.serviceRoleKey)
    const anon = createClient(cfg.apiUrl, cfg.anonKey)
    ownerA = await createRealUser(admin, anon)
    ownerB = await createRealUser(admin, anon)
    createdUserIds.push(ownerA.id, ownerB.id)

    householdA = createHousehold(ownerA.id)
    householdB = createHousehold(ownerB.id)

    // ONE account each (accounts are entitlement-limited on Free — 3
    // active max, Etapa 6A.3a — confirmed directly: a bulk insert past
    // that limit fails closed with `entitlement_limit_exceeded`, the same
    // trigger every real insert path goes through). `transactions` is
    // explicitly "always Free, never gated"
    // (docs/billing-architecture.md's own Free/Pro matrix), so it's the
    // real, uncapped table this suite bulk-seeds instead.
    const accountA = dbQueryLocal(
      `insert into public.accounts (household_id, name, type, currency) values ('${householdA}', 'Main Cash', 'cash', 'RON') returning id`,
    )[0]!.id as string
    const accountB = dbQueryLocal(
      `insert into public.accounts (household_id, name, type, currency) values ('${householdB}', 'Main Cash', 'cash', 'RON') returning id`,
    )[0]!.id as string

    // Bulk-seed household A with 1,501 transactions (3 full PAGE_SIZE=500
    // pages + 1 short page) in one fast statement — 1,501 individual round
    // trips would make this suite impractically slow.
    dbQueryLocal(
      `insert into public.transactions (household_id, account_id, type, amount, currency, occurred_at, merchant) ` +
        `select '${householdA}', '${accountA}', 'expense', 10.00, 'RON', '2026-01-01', 'Bulk Merchant ' || i ` +
        `from generate_series(1, ${HOUSEHOLD_A_TRANSACTION_COUNT}) as i`,
    )
    // A small, clearly-distinguishable dataset for household B — proves
    // isolation from BOTH directions, not just "A never sees B".
    dbQueryLocal(
      `insert into public.transactions (household_id, account_id, type, amount, currency, occurred_at, merchant) values ` +
        `('${householdB}', '${accountB}', 'expense', 5.00, 'RON', '2026-01-01', 'B Transaction One'), ` +
        `('${householdB}', '${accountB}', 'expense', 6.00, 'RON', '2026-01-01', 'B Transaction Two')`,
    )

    removeStaleContainer()
    envFile = writeTempEnvFile({ MONEIRO_ALLOWED_ORIGINS: ALLOWED_ORIGIN })
    functionsProcess = await startFunctionsServe(envFile.path, READY_TIMEOUT_MS)

    // Warmup: any well-formed response (200/401/403) proves the real
    // function is up and serving, without asserting its content yet.
    const deadline = Date.now() + READY_TIMEOUT_MS
    for (;;) {
      const res = await callExport(cfg.apiUrl, { token: ownerA.token }).catch(() => null)
      if (res && [200, 401, 403].includes(res.status)) break
      if (Date.now() > deadline) throw new Error('export-household never became ready in time')
      await new Promise((r) => setTimeout(r, 500))
    }
  }, 120_000)

  afterAll(async () => {
    functionsProcess?.kill()
    removeStaleContainer()
    envFile?.cleanup()
    const admin = createClient(cfg.apiUrl, cfg.serviceRoleKey)
    for (const id of createdUserIds) {
      try {
        await admin.auth.admin.deleteUser(id)
      } catch {
        // best-effort — `supabase db reset --local` cleans everything anyway
      }
    }
  }, 30_000)

  it('1. a real 1,501-row export (3 full pages + 1 short page) round-trips every row exactly once, with a correct manifest, and none of household B\'s data', async () => {
    const res = await callExport(cfg.apiUrl, { token: ownerA.token })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/octet-stream')
    expect(res.bodyBytes).not.toBeNull()

    const files = readZipEntries(res.bodyBytes!)
    expect(files.has('manifest.json')).toBe(true)
    expect(files.has('transactions.csv')).toBe(true)

    const manifest = JSON.parse(files.get('manifest.json')!)
    const transactionsEntry = manifest.tables.find((t: { table: string }) => t.table === 'transactions')
    expect(transactionsEntry.rowCount).toBe(HOUSEHOLD_A_TRANSACTION_COUNT)
    expect(manifest.limits.pageSize).toBe(500)
    expect(typeof manifest.consistencyNote).toBe('string')

    const csv = files.get('transactions.csv')!
    const lines = csv.trimEnd().split('\r\n')
    const header = lines[0]!.split(',')
    const idIndex = header.indexOf('id')
    const merchantIndex = header.indexOf('merchant')
    expect(idIndex).toBeGreaterThanOrEqual(0)
    const dataLines = lines.slice(1)

    // Zero omissions, zero duplicates — every real row appears exactly once.
    expect(dataLines).toHaveLength(HOUSEHOLD_A_TRANSACTION_COUNT)
    const ids = dataLines.map((line) => line.split(',')[idIndex])
    expect(new Set(ids).size).toBe(HOUSEHOLD_A_TRANSACTION_COUNT)

    // Every row is genuinely household A's own — RLS-isolated over real HTTP, not a mock's promise.
    const merchants = dataLines.map((line) => line.split(',')[merchantIndex])
    expect(merchants.every((n) => n?.startsWith('Bulk Merchant'))).toBe(true)
    expect(csv).not.toContain('B Transaction')
  }, 60_000)

  it('2. household B (a small, separate dataset) sees only its own 2 rows over real HTTP — never household A\'s 1,501', async () => {
    const res = await callExport(cfg.apiUrl, { token: ownerB.token })
    expect(res.status).toBe(200)
    const files = readZipEntries(res.bodyBytes!)
    const csv = files.get('transactions.csv')!
    const dataLines = csv.trimEnd().split('\r\n').slice(1)
    expect(dataLines).toHaveLength(2)
    expect(csv).toContain('B Transaction One')
    expect(csv).toContain('B Transaction Two')
    expect(csv).not.toContain('Bulk Merchant')
  }, 30_000)

  it('3. a missing token is rejected with a real 401 from the real deployed function', async () => {
    const res = await callExport(cfg.apiUrl, { token: null })
    expect(res.status).toBe(401)
  })

  it('4. an OPTIONS preflight from the approved origin gets a genuine CORS-allow response from our own handler', async () => {
    const res = await fetch(`${cfg.apiUrl}/functions/v1/export-household`, {
      method: 'OPTIONS',
      headers: { Origin: ALLOWED_ORIGIN, Connection: 'close' },
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS')
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('authorization')
  })
})
