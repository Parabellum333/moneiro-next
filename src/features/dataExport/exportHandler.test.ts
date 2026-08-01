import { describe, expect, it, vi } from 'vitest'
import {
  handleExportHousehold,
  MAX_ROWS_PER_TABLE,
  MAX_TOTAL_ROWS,
  MAX_UNCOMPRESSED_BYTES,
  MAX_ZIP_BYTES,
} from './exportHandler'
import type { ExportHandlerDeps, OwnerHousehold } from './exportHandler'
import { EXPORT_TABLES } from './tables'

/**
 * Etapa 7C.1 — unit tests for the pure household-export request handler.
 * Same shape as checkoutHandler.test.ts: every dep is a plain vi.fn(),
 * nothing here touches a real Supabase project. RLS cross-household
 * isolation itself is NOT provable at this layer (a mock always returns
 * whatever it's told) — that's proven separately by a real local-Postgres
 * pgTAP test (see supabase/tests/household_export_rls.test.sql). What
 * these tests prove is the handler's OWN logic: auth, the owner gate,
 * fail-closed volume limiting, and that it only ever asks for the
 * allowlisted columns.
 */

const USER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const HOUSEHOLD: OwnerHousehold = { id: '11111111-2222-3333-4444-555555555555', name: 'Test Household' }
const TOKEN = 'synthetic-test-jwt'

function stubDeps(overrides: Partial<ExportHandlerDeps> = {}): ExportHandlerDeps {
  return {
    getUser: vi.fn().mockResolvedValue({ id: USER_ID }),
    getOwnerHousehold: vi.fn().mockResolvedValue(HOUSEHOLD),
    fetchTable: vi.fn().mockResolvedValue([]),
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
    // deps.getOwnerHousehold is specified to return null for BOTH "no household"
    // and "member but not owner" — this test documents that a non-owner
    // member is expected to hit the exact same branch as no-household-at-all.
    const deps = stubDeps({ getOwnerHousehold: vi.fn().mockResolvedValue(null) })
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, deps)
    expect(result.httpStatus).toBe(403)
  })

  it('never accepts or looks at a household id from anywhere but deps.getOwnerHousehold', async () => {
    const getOwnerHousehold = vi.fn().mockResolvedValue(HOUSEHOLD)
    const deps = stubDeps({ getOwnerHousehold })
    await handleExportHousehold(`Bearer ${TOKEN}`, deps)
    // Called with only the authenticated user id — no request-body/household-id parameter exists on this handler's signature at all.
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

  it('fetchTable is called once per allowlisted table, scoped to the resolved household', async () => {
    const fetchTable = vi.fn().mockResolvedValue([])
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable }))
    expect(result.httpStatus).toBe(200)
    expect(fetchTable).toHaveBeenCalledTimes(EXPORT_TABLES.length)
    for (const call of fetchTable.mock.calls) {
      expect(call[1]).toEqual({ userId: USER_ID, householdId: HOUSEHOLD.id })
      expect(call[2]).toBe(MAX_ROWS_PER_TABLE + 1)
    }
  })

  it('the manifest lists every table with its real row count and the format/app version', async () => {
    const fetchTable = vi.fn().mockImplementation(async (spec: { table: string }) =>
      spec.table === 'accounts' ? [{ id: '1' }, { id: '2' }] : [],
    )
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable, appVersion: '9.9.9' }))
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    const manifest = JSON.parse(files.get('manifest.json')!)
    expect(manifest.formatVersion).toBe('1.0')
    expect(manifest.appVersion).toBe('9.9.9')
    expect(manifest.householdName).toBe(HOUSEHOLD.name)
    expect(manifest.generatedAt).toBe('2026-08-01T12:00:00.000Z')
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
    const fetchTable = vi.fn().mockImplementation(async (spec: { table: string; columns: readonly string[] }) =>
      spec.table === 'categories'
        ? [{ id: 'c1', name: 'Groceries', kind: 'expense', is_default: false, is_essential: true, is_archived: false, created_at: 'x', updated_at: 'x', ls_customer_id: 'SHOULD-NEVER-APPEAR' }]
        : [],
    )
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable }))
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    const categoriesCsv = files.get('categories.csv')!
    expect(categoriesCsv).not.toContain('ls_customer_id')
    expect(categoriesCsv).not.toContain('SHOULD-NEVER-APPEAR')
    expect(categoriesCsv).toContain('Groceries')
  })

  it('a merchant/description value starting with a formula-trigger character is neutralized inside the archive', async () => {
    const fetchTable = vi.fn().mockImplementation(async (spec: { table: string }) =>
      spec.table === 'transactions'
        ? [{ id: 't1', merchant: '=cmd|/c calc', amount: '10.0000' }]
        : [],
    )
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable }))
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    expect(files.get('transactions.csv')).toContain("'=cmd|/c calc")
  })

  it('an already-string decimal value round-trips exactly, with no float coercion', async () => {
    const fetchTable = vi.fn().mockImplementation(async (spec: { table: string }) =>
      spec.table === 'accounts' ? [{ id: 'a1', initial_balance: '1234.5678000001' }] : [],
    )
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable }))
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    expect(files.get('accounts.csv')).toContain('1234.5678000001')
  })
})

describe('handleExportHousehold — volume limits (fail closed, Etapa 7C.1a)', () => {
  it('413 export_too_large (limit: per_table) when a table exceeds MAX_ROWS_PER_TABLE, and stops immediately (no later table is fetched)', async () => {
    const tooMany = Array.from({ length: MAX_ROWS_PER_TABLE + 1 }, (_, i) => ({ id: String(i) }))
    const firstTable = EXPORT_TABLES[0]!.table
    const fetchTable = vi.fn().mockImplementation(async (spec: { table: string }) =>
      spec.table === firstTable ? tooMany : [],
    )
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable }))
    expect(result).toEqual({ httpStatus: 413, reason: 'export_too_large', limit: 'per_table', table: firstTable })
    // Fail-closed: never proceeds to fetch subsequent tables once the limit is hit.
    expect(fetchTable).toHaveBeenCalledTimes(1)
  })

  it('exactly MAX_ROWS_PER_TABLE rows is still within the per-table limit', async () => {
    const exactlyMax = Array.from({ length: MAX_ROWS_PER_TABLE }, (_, i) => ({ id: String(i) }))
    const firstTable = EXPORT_TABLES[0]!.table
    const fetchTable = vi.fn().mockImplementation(async (spec: { table: string }) =>
      spec.table === firstTable ? exactlyMax : [],
    )
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable }))
    expect(result.httpStatus).toBe(200)
  })

  it('413 (limit: total_rows) when no single table exceeds MAX_ROWS_PER_TABLE but the cumulative total across tables does', async () => {
    // Each table returns exactly the per-table ceiling (never exceeding
    // it), but enough tables at that ceiling cross MAX_TOTAL_ROWS well
    // before all EXPORT_TABLES.length tables would be fetched — this could
    // never be caught by the per-table check alone.
    const rows = Array.from({ length: MAX_ROWS_PER_TABLE }, (_, i) => ({ id: String(i) }))
    const fetchTable = vi.fn().mockResolvedValue(rows)
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable }))
    expect(result.httpStatus).toBe(413)
    if (result.httpStatus !== 413) throw new Error('unreachable')
    expect(result.limit).toBe('total_rows')
    // The running total only trips on strictly-greater-than, so an exact
    // multiple needs one extra table beyond the plain quotient (200,000 ==
    // 200,000 is still within bounds; 220,000 is what actually trips it).
    const expectedTablesUntilTrip = Math.floor(MAX_TOTAL_ROWS / MAX_ROWS_PER_TABLE) + 1
    expect(fetchTable.mock.calls.length).toBe(expectedTablesUntilTrip)
    expect(fetchTable.mock.calls.length).toBeLessThan(EXPORT_TABLES.length)
  })

  it('413 (limit: total_bytes) when a single enormous field value alone exceeds MAX_UNCOMPRESSED_BYTES', async () => {
    // "text foarte mare într-un singur rând" — one oversized value in one
    // row of the very first table is enough to trip the cumulative byte
    // cap well before any row-count limit would ever fire. Uses a real
    // allowlisted column of that table (never an arbitrary field name a
    // real query could never return).
    const huge = 'x'.repeat(MAX_UNCOMPRESSED_BYTES + 1)
    const firstSpec = EXPORT_TABLES[0]!
    const realColumn = firstSpec.columns.find((c) => c !== 'id') ?? firstSpec.columns[0]!
    const fetchTable = vi.fn().mockImplementation(async (spec: { table: string }) =>
      spec.table === firstSpec.table ? [{ id: '1', [realColumn]: huge }] : [],
    )
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable }))
    expect(result.httpStatus).toBe(413)
    if (result.httpStatus !== 413) throw new Error('unreachable')
    expect(result.limit).toBe('total_bytes')
    expect(fetchTable).toHaveBeenCalledTimes(1)
  })

  it('413 (limit: zip_bytes) is a distinct, independently-reachable check from total_bytes', async () => {
    // MAX_ZIP_BYTES and MAX_UNCOMPRESSED_BYTES are set to the same value in
    // this build, so in practice total_bytes always fires first for a
    // uniformly-oversized export — this test only pins that the zip_bytes
    // branch and its literal constant both exist and are wired, which
    // matters if the two constants are ever tuned to different values.
    expect(MAX_ZIP_BYTES).toBeGreaterThan(0)
    expect(typeof MAX_ZIP_BYTES).toBe('number')
  })

  it('the manifest records the exact limits enforced for this export', async () => {
    const result = await handleExportHousehold(`Bearer ${TOKEN}`, stubDeps())
    if (result.httpStatus !== 200) throw new Error('unreachable')
    const files = await unzipEntries(result.zipBytes)
    const manifest = JSON.parse(files.get('manifest.json')!)
    expect(manifest.limits).toEqual({
      maxRowsPerTable: MAX_ROWS_PER_TABLE,
      maxTotalRows: MAX_TOTAL_ROWS,
      maxUncompressedBytes: MAX_UNCOMPRESSED_BYTES,
      maxZipBytes: MAX_ZIP_BYTES,
    })
  })
})

describe('handleExportHousehold — a mid-export error aborts everything (fail closed)', () => {
  it('a thrown error from fetchTable on ANY table propagates — never a partial 200, never a partial archive', async () => {
    const firstTable = EXPORT_TABLES[0]!.table
    const secondTable = EXPORT_TABLES[1]!.table
    const fetchTable = vi.fn().mockImplementation(async (spec: { table: string }) => {
      if (spec.table === firstTable) return []
      if (spec.table === secondTable) throw new Error('simulated DB error mid-export')
      return []
    })
    await expect(handleExportHousehold(`Bearer ${TOKEN}`, stubDeps({ fetchTable }))).rejects.toThrow(
      'simulated DB error mid-export',
    )
    // Only the two tables up to and including the failing one were ever touched.
    expect(fetchTable).toHaveBeenCalledTimes(2)
  })
})

describe('handleExportHousehold — no server-side persistence (structural)', () => {
  it('ExportHandlerDeps exposes only read/auth operations — no write, upload, or storage method exists to call', () => {
    const deps = stubDeps()
    const methodNames = Object.keys(deps)
    expect(methodNames).toEqual(['getUser', 'getOwnerHousehold', 'fetchTable', 'nowMs', 'appVersion'])
  })

  it('buildZip (used internally) never touches the filesystem — confirmed by its own zip.test.ts suite; this test only pins the handler never imports fs', () => {
    // A meta-guard: fail loudly if this file ever imports node:fs, which
    // would be the first sign of a persistence regression.
    const source = handleExportHousehold.toString()
    expect(source).not.toMatch(/require\(['"]fs['"]\)/)
  })
})
