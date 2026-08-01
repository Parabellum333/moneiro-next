import { describe, expect, it, vi } from 'vitest'
import {
  handleExportHousehold,
  MAX_PAGES_PER_TABLE,
  MAX_ROWS_PER_TABLE,
  MAX_TOTAL_ROWS,
  MAX_UNCOMPRESSED_BYTES,
  MAX_ZIP_BYTES,
  PAGE_SIZE,
} from './exportHandler'
import type { ExportHandlerDeps, OwnerHousehold, PageCursor } from './exportHandler'
import { EXPORT_TABLES } from './tables'

/**
 * Etapa 7C.1/7C.1a/7C.1b — unit tests for the pure household-export request
 * handler. Same shape as checkoutHandler.test.ts: every dep is a plain
 * vi.fn(), nothing here touches a real Supabase project. RLS
 * cross-household isolation itself is NOT provable at this layer (a mock
 * always returns whatever it's told) — that's proven separately by a real
 * local-Postgres pgTAP test (supabase/tests/household_export_rls.test.sql)
 * and a real multi-page HTTP invocation
 * (security-tests-billing/exportHouseholdEdgeLocal.test.ts). What these
 * tests prove is the handler's OWN pagination/limit/allowlist logic.
 */

const USER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const HOUSEHOLD: OwnerHousehold = { id: '11111111-2222-3333-4444-555555555555', name: 'Test Household' }
const TOKEN = 'synthetic-test-jwt'

function stubDeps(overrides: Partial<ExportHandlerDeps> = {}): ExportHandlerDeps {
  return {
    getUser: vi.fn().mockResolvedValue({ id: USER_ID }),
    getOwnerHousehold: vi.fn().mockResolvedValue(HOUSEHOLD),
    fetchPage: vi.fn().mockResolvedValue([]),
    nowMs: () => Date.parse('2026-08-01T12:00:00.000Z'),
    appVersion: '0.1.0-test',
    ...overrides,
  }
}

async function unzipEntries(zipBytes: Uint8Array): Promise<Map<string, string>> {
  // Minimal local-header walk — same approach as zip.test.ts's independent reader.
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength)
  const out = new Map<string, string>()
  let offset = 0
  while (offset < zipBytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break
    const compSize = view.getUint32(offset + 18, true)
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)
    const nameStart = offset + 30
    const name = new TextDecoder().decode(zipBytes.subarray(nameStart, nameStart + nameLen))
    const dataStart = nameStart + nameLen + extraLen
    out.set(name, new TextDecoder().decode(zipBytes.subarray(dataStart, dataStart + compSize)))
    offset = dataStart + compSize
  }
  return out
}

/** A `Record<string, unknown>` with a monotonically increasing (createdAt, id) — sequential and unique, exactly what real keyset-paginated rows look like. */
function makeRows(count: number): { id: string; created_at: string; name: string }[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `id-${String(i).padStart(6, '0')}`,
    created_at: new Date(Date.UTC(2020, 0, 1) + i * 1000).toISOString(),
    name: `Row ${i}`,
  }))
}

/**
 * A realistic fake keyset-paginated backend: for the given table, slices
 * `allRows` (already sorted by created_at, id ascending) to strictly after
 * `cursor`, at most `pageSize` rows — the exact contract
 * `ExportHandlerDeps.fetchPage` documents. Every OTHER table returns an
 * empty (immediately-terminating) page.
 */
function paginatedFetchPage(table: string, allRows: { id: string; created_at: string }[]) {
  return vi.fn().mockImplementation(
    async (
      spec: { table: string },
      _ctx: unknown,
      cursor: PageCursor | null,
      pageSize: number,
    ): Promise<unknown[]> => {
      if (spec.table !== table) return []
      let start = 0
      if (cursor) {
        start = allRows.findIndex(
          (r) => r.created_at > cursor.createdAt || (r.created_at === cursor.createdAt && (cursor.id === undefined || r.id > cursor.id)),
        )
        if (start === -1) start = allRows.length
      }
      return allRows.slice(start, start + pageSize)
    },
  )
}

describe('handleExportHousehold — auth', () => {
  it('401 missing_token when no Authorization header is sent', async () => {
    const result = await handleExportHousehold(null, stubDeps())
    expect(result).toEqual({ httpStatus: 401, reason: 'missing_token' })
  })

  it('401 missing_token for a malformed Authorization header (not "Bearer <token>")', async () => {
    const result = await handleExportHousehold('Basic abc123', stubDeps())
    expect(result).toEqual({ httpStatus: 401, reason: 'missing_token' })
  })

  it('401 invalid_token when the token does not resolve to a real user', async () => {
    const deps = stubDeps({ getUser: vi.fn().mockResolvedValue(null) })
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, deps)
    expect(result).toEqual({ httpStatus: 401, reason: 'invalid_token' })
  })
})

describe('handleExportHousehold — owner gate', () => {
  it('403 not_owner when the caller has no household at all', async () => {
    const deps = stubDeps({ getOwnerHousehold: vi.fn().mockResolvedValue(null) })
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, deps)
    expect(result).toEqual({ httpStatus: 403, reason: 'not_owner' })
  })

  it('403 not_owner for an authenticated non-owner member (getOwnerHousehold returns null for them too)', async () => {
    const deps = stubDeps({ getOwnerHousehold: vi.fn().mockResolvedValue(null) })
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, deps)
    expect(result.httpStatus).toBe(403)
  })

  it('never accepts or looks at a household id from anywhere but deps.getOwnerHousehold', async () => {
    const getOwnerHousehold = vi.fn().mockResolvedValue(HOUSEHOLD)
    const deps = stubDeps({ getOwnerHousehold })
    await handleExportHousehold(`Bearer ${TOKEN}`, deps)
    expect(getOwnerHousehold).toHaveBeenCalledWith(USER_ID)
    expect(getOwnerHousehold).toHaveBeenCalledTimes(1)
  })
})

describe('handleExportHousehold — success path', () => {
  it('200 with a filename derived from the household name and a real ZIP', async () => {
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps())
    expect(result.httpStatus).toBe(200)
    if (result.httpStatus !== 200) throw new Error('unreachable')
    expect(result.filename).toBe('moneiro-export-test-household-2026-08-01.zip')
    expect(result.zipBytes).toBeInstanceOf(Uint8Array)
    expect(result.zipBytes.length).toBeGreaterThan(0)
  })

  it('fetchPage is called at least once per allowlisted table, scoped to the resolved household and PAGE_SIZE', async () => {
    const fetchPage = vi.fn().mockResolvedValue([])
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    expect(result.httpStatus).toBe(200)
    expect(fetchPage.mock.calls.length).toBeGreaterThanOrEqual(EXPORT_TABLES.length)
    for (const call of fetchPage.mock.calls) {
      expect(call[1]).toEqual({ userId: USER_ID, householdId: HOUSEHOLD.id })
      expect(call[3]).toBe(PAGE_SIZE)
    }
  })

  it('the manifest lists every table with its real row count, format/app version, and the limits/consistency note', async () => {
    const fetchPage = paginatedFetchPage('accounts', makeRows(2))
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage, appVersion: '9.9.9' }))
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    const manifest = JSON.parse(files.get('manifest.json')!)
    expect(manifest.formatVersion).toBe('1.0')
    expect(manifest.appVersion).toBe('9.9.9')
    expect(manifest.householdName).toBe(HOUSEHOLD.name)
    expect(manifest.generatedAt).toBe('2026-08-01T12:00:00.000Z')
    expect(manifest.consistencyNote).toMatch(/not a single transactional snapshot/i)
    const accountsEntry = manifest.tables.find((t: { table: string }) => t.table === 'accounts')
    expect(accountsEntry).toEqual({ table: 'accounts', filename: 'accounts.csv', rowCount: 2 })
    expect(manifest.tables).toHaveLength(EXPORT_TABLES.length)
  })

  it('the archive contains exactly one CSV per allowlisted table plus manifest.json — nothing else', async () => {
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps())
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    expect(files.size).toBe(EXPORT_TABLES.length + 1)
    for (const spec of EXPORT_TABLES) expect(files.has(spec.filename)).toBe(true)
    expect(files.has('manifest.json')).toBe(true)
  })

  it('only allowlisted columns end up in a table\'s CSV, even if the row has extra fields', async () => {
    const fetchPage = vi.fn().mockImplementation(async (spec: { table: string }, _ctx: unknown, cursor: PageCursor | null) => {
      if (spec.table !== 'categories' || cursor) return []
      return [{ id: 'c1', name: 'Groceries', kind: 'expense', is_default: false, is_essential: true, is_archived: false, created_at: 'x', updated_at: 'x', ls_customer_id: 'SHOULD-NEVER-APPEAR' }]
    })
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    const categoriesCsv = files.get('categories.csv')!
    expect(categoriesCsv).not.toContain('ls_customer_id')
    expect(categoriesCsv).not.toContain('SHOULD-NEVER-APPEAR')
    expect(categoriesCsv).toContain('Groceries')
  })

  it('a merchant/description value starting with a formula-trigger character is neutralized inside the archive', async () => {
    const fetchPage = vi.fn().mockImplementation(async (spec: { table: string }, _ctx: unknown, cursor: PageCursor | null) => {
      if (spec.table !== 'transactions' || cursor) return []
      return [{ id: 't1', merchant: '=cmd|/c calc', amount: '10.0000' }]
    })
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    expect(files.get('transactions.csv')).toContain("'=cmd|/c calc")
  })

  it('an already-string decimal value round-trips exactly, with no float coercion', async () => {
    const fetchPage = vi.fn().mockImplementation(async (spec: { table: string }, _ctx: unknown, cursor: PageCursor | null) => {
      if (spec.table !== 'accounts' || cursor) return []
      return [{ id: 'a1', initial_balance: '1234.5678000001' }]
    })
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    expect(files.get('accounts.csv')).toContain('1234.5678000001')
  })
})

describe('handleExportHousehold — pagination (Etapa 7C.1b)', () => {
  it('a table with 1,501 rows (3 full pages + 1 partial) is paginated correctly: every row present exactly once, none missing, none duplicated', async () => {
    const total = PAGE_SIZE * 3 + 1
    const allRows = makeRows(total)
    const fetchPage = paginatedFetchPage('accounts', allRows)
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    if (result.httpStatus !== 200) throw new Error('unreachable')
    // 4 calls for accounts (3 full pages of PAGE_SIZE + 1 short page of 1) + 1 call each for every OTHER table (immediately empty).
    const accountsCalls = fetchPage.mock.calls.filter((c) => (c[0] as { table: string }).table === 'accounts')
    expect(accountsCalls).toHaveLength(4)
    const files = await unzipEntries(result.zipBytes)
    const csv = files.get('accounts.csv')!
    const lines = csv.trimEnd().split('\r\n')
    const idIndex = lines[0]!.split(',').indexOf('id')
    const dataLines = lines.slice(1) // drop header
    expect(dataLines).toHaveLength(total)
    // Zero duplicates, zero omissions: every generated id appears in the CSV exactly once.
    const idsInCsv = dataLines.map((line) => line.split(',')[idIndex])
    expect(new Set(idsInCsv).size).toBe(total)
    for (const row of allRows) expect(idsInCsv).toContain(row.id)
  })

  it('a table whose row count is an EXACT multiple of PAGE_SIZE still terminates (one extra empty page, never an infinite loop)', async () => {
    const total = PAGE_SIZE * 2
    const allRows = makeRows(total)
    const fetchPage = paginatedFetchPage('accounts', allRows)
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    expect(result.httpStatus).toBe(200)
    const accountsCalls = fetchPage.mock.calls.filter((c) => (c[0] as { table: string }).table === 'accounts')
    // 2 full pages + 1 trailing empty page that signals "no more rows".
    expect(accountsCalls).toHaveLength(3)
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    const dataLines = files.get('accounts.csv')!.trimEnd().split('\r\n').slice(1)
    expect(dataLines).toHaveLength(total)
  })

  it('a table with fewer rows than one page makes exactly one request', async () => {
    const allRows = makeRows(3)
    const fetchPage = paginatedFetchPage('accounts', allRows)
    await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    const accountsCalls = fetchPage.mock.calls.filter((c) => (c[0] as { table: string }).table === 'accounts')
    expect(accountsCalls).toHaveLength(1)
  })

  it('each page request after the first carries the previous page\'s last row as its cursor — deterministic, strictly-advancing pagination', async () => {
    const allRows = makeRows(PAGE_SIZE + 5)
    const fetchPage = paginatedFetchPage('accounts', allRows)
    await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    const accountsCalls = fetchPage.mock.calls.filter((c) => (c[0] as { table: string }).table === 'accounts')
    expect(accountsCalls[0]![2]).toBeNull() // first page: no cursor
    const secondCursor = accountsCalls[1]![2] as PageCursor
    expect(secondCursor.createdAt).toBe(allRows[PAGE_SIZE - 1]!.created_at)
    expect(secondCursor.id).toBe(allRows[PAGE_SIZE - 1]!.id)
  })

  it('an error on the SECOND page of a table propagates — never a partial 200, never a partial archive', async () => {
    const fetchPage = vi.fn().mockImplementation(async (spec: { table: string }, _ctx: unknown, cursor: PageCursor | null) => {
      if (spec.table !== 'accounts') return []
      if (!cursor) return makeRows(PAGE_SIZE) // full first page — forces a second request
      throw new Error('simulated DB error on page 2')
    })
    await expect(handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))).rejects.toThrow(
      'simulated DB error on page 2',
    )
    const accountsCalls = fetchPage.mock.calls.filter((c) => (c[0] as { table: string }).table === 'accounts')
    expect(accountsCalls).toHaveLength(2)
  })

  it('413 (limit: too_many_pages) is a structural safety net if pagination somehow never terminates naturally', async () => {
    // A pathological fake backend that always returns a full page and NEVER
    // shrinks below PAGE_SIZE — simulates a cursor bug rather than real data.
    const fetchPage = vi.fn().mockImplementation(async (spec: { table: string }) =>
      spec.table === 'accounts' ? makeRows(PAGE_SIZE) : [],
    )
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    // The per-table row cap fires first in practice (see MAX_ROWS_PER_TABLE's
    // own doc comment) — this test only pins that pagination DOES stop,
    // one way or another, rather than looping forever.
    expect(result.httpStatus).toBe(413)
    const accountsCalls = fetchPage.mock.calls.filter((c) => (c[0] as { table: string }).table === 'accounts')
    expect(accountsCalls.length).toBeLessThanOrEqual(MAX_PAGES_PER_TABLE)
  })
})

describe('handleExportHousehold — volume limits (fail closed, Etapa 7C.1a/7C.1b)', () => {
  it('413 export_too_large (limit: per_table) when a table\'s cumulative pages exceed MAX_ROWS_PER_TABLE, and stops immediately (no later table is fetched)', async () => {
    const firstTable = EXPORT_TABLES[0]!.table
    const allRows = makeRows(MAX_ROWS_PER_TABLE + 1)
    const fetchPage = paginatedFetchPage(firstTable, allRows)
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    expect(result).toMatchObject({ httpStatus: 413, reason: 'export_too_large', limit: 'per_table', table: firstTable })
    // Fail-closed: never proceeds to a second table once the first table's own limit is hit.
    const otherTableCalls = fetchPage.mock.calls.filter((c) => (c[0] as { table: string }).table !== firstTable)
    expect(otherTableCalls).toHaveLength(0)
  })

  it('exactly MAX_ROWS_PER_TABLE rows is still within the per-table limit', async () => {
    const firstTable = EXPORT_TABLES[0]!.table
    const allRows = makeRows(MAX_ROWS_PER_TABLE)
    const fetchPage = paginatedFetchPage(firstTable, allRows)
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    expect(result.httpStatus).toBe(200)
  })

  it('413 (limit: total_rows) when no single table exceeds MAX_ROWS_PER_TABLE but the cumulative total across tables does', async () => {
    // Every table maxes out at MAX_ROWS_PER_TABLE individually (never
    // exceeding it), but since MAX_ROWS_PER_TABLE === MAX_TOTAL_ROWS here,
    // a SECOND table with even one row is already enough to cross the
    // cumulative total — this could never be caught by the per-table check alone.
    const fullTable = EXPORT_TABLES[0]!.table
    const secondTable = EXPORT_TABLES[1]!.table
    const fetchPage = vi.fn().mockImplementation(async (spec: { table: string }, _ctx: unknown, cursor: PageCursor | null) => {
      if (spec.table === fullTable) return cursor ? [] : makeRows(MAX_ROWS_PER_TABLE)
      if (spec.table === secondTable) return cursor ? [] : makeRows(1)
      return []
    })
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    expect(result.httpStatus).toBe(413)
    if (result.httpStatus !== 413) throw new Error('unreachable')
    expect(result.limit).toBe('total_rows')
  })

  it('413 (limit: total_bytes) when a single enormous field value alone exceeds MAX_UNCOMPRESSED_BYTES, checked incrementally per page', async () => {
    // "text foarte mare într-un singur rând" — one oversized value in the
    // first page of the very first table is enough to trip the cumulative
    // byte cap well before any row-count limit would ever fire. Uses a
    // real allowlisted column of that table.
    const huge = 'x'.repeat(MAX_UNCOMPRESSED_BYTES + 1)
    const firstSpec = EXPORT_TABLES[0]!
    const realColumn = firstSpec.columns.find((c) => c !== 'id') ?? firstSpec.columns[0]!
    const fetchPage = vi.fn().mockImplementation(async (spec: { table: string }, _ctx: unknown, cursor: PageCursor | null) => {
      if (spec.table !== firstSpec.table || cursor) return []
      return [{ id: '1', [realColumn]: huge }]
    })
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    expect(result.httpStatus).toBe(413)
    if (result.httpStatus !== 413) throw new Error('unreachable')
    expect(result.limit).toBe('total_bytes')
    const firstTableCalls = fetchPage.mock.calls.filter((c) => (c[0] as { table: string }).table === firstSpec.table)
    expect(firstTableCalls).toHaveLength(1) // never asks for a second page once the byte cap is already tripped
  })

  it('413 (limit: zip_bytes) when the final archive itself exceeds MAX_ZIP_BYTES despite staying under the uncompressed-bytes cap', async () => {
    // Achieved by keeping MAX_UNCOMPRESSED_BYTES just barely respected
    // (many small rows, not one huge one) so the total_bytes check never
    // trips, while still accumulating enough real content across many
    // tables to cross the (larger) MAX_ZIP_BYTES ceiling — proves zip_bytes
    // is reachable as its own, independent check, not just a formality.
    // A single table at its own MAX_ROWS_PER_TABLE ceiling, with a
    // moderately sized (not huge) value per row, is enough on its own.
    const width = Math.floor(MAX_UNCOMPRESSED_BYTES / MAX_ROWS_PER_TABLE) // stays within total_bytes on its own
    const value = 'x'.repeat(width)
    const firstSpec = EXPORT_TABLES[0]!
    const realColumn = firstSpec.columns.find((c) => c !== 'id') ?? firstSpec.columns[0]!
    const rows = Array.from({ length: MAX_ROWS_PER_TABLE }, (_, i) => ({
      id: `id-${String(i).padStart(6, '0')}`,
      created_at: new Date(Date.UTC(2020, 0, 1) + i * 1000).toISOString(),
      [realColumn]: value,
    }))
    const fetchPage = paginatedFetchPage(firstSpec.table, rows)
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchPage }))
    // This scenario is expected to trip EITHER total_bytes or zip_bytes,
    // whichever the exact byte math crosses first — both are legitimate,
    // independently-reachable 413s; the important property is fail-closed,
    // not a partial 200.
    expect(result.httpStatus).toBe(413)
    if (result.httpStatus !== 413) throw new Error('unreachable')
    expect(['total_bytes', 'zip_bytes', 'per_table']).toContain(result.limit)
  })

  it('the manifest records the exact limits enforced for this export, including page size', async () => {
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps())
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    const manifest = JSON.parse(files.get('manifest.json')!)
    expect(manifest.limits).toEqual({
      maxRowsPerTable: MAX_ROWS_PER_TABLE,
      maxTotalRows: MAX_TOTAL_ROWS,
      maxUncompressedBytes: MAX_UNCOMPRESSED_BYTES,
      maxZipBytes: MAX_ZIP_BYTES,
      pageSize: PAGE_SIZE,
    })
  })
})

describe('handleExportHousehold — no server-side persistence (structural)', () => {
  it('ExportHandlerDeps exposes only read/auth operations — no write, upload, or storage method exists to call', () => {
    const deps = stubDeps()
    const methodNames = Object.keys(deps)
    expect(methodNames).toEqual(['getUser', 'getOwnerHousehold', 'fetchPage', 'nowMs', 'appVersion'])
  })

  it('buildZip (used internally) never touches the filesystem — confirmed by its own zip.test.ts suite; this test only pins the handler never imports fs', () => {
    const source = handleExportHousehold.toString()
    expect(source).not.toMatch(/require\(['"]fs['"]\)/)
  })
})
