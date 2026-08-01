/**
 * Etapa 7C.1 — the pure household-export request handler. Same
 * architecture as `checkoutHandler.ts`/`portalHandler.ts`: all I/O (JWT
 * verification, the owner-household lookup, every table read) is
 * injected, so the whole policy — including the owner-only gate and the
 * per-table volume limit — is unit-testable with fake deps and no real
 * network, real Supabase project, or real household data.
 * `supabase/functions/export-household/index.ts` imports and calls
 * `handleExportHousehold` directly — production and
 * `exportHandler.test.ts` run the identical function.
 *
 * Deliberately does NOT accept a household id from the caller anywhere —
 * `deps.getOwnerHousehold` resolves it purely from the authenticated
 * user's own id (docs/data-lifecycle.md § 3: "Household-ul trebuie derivat
 * server-side din utilizatorul autentificat; nu accepta household_id
 * arbitrar de la client").
 */

// Etapa 7C.1 — these local imports use explicit `.ts` extensions (allowed by
// `allowImportingTsExtensions` in tsconfig.app.json) because this module is
// also imported directly by the Deno Edge Function entrypoint
// (supabase/functions/export-household/index.ts), and Deno's module
// resolution requires an explicit extension on every local specifier —
// unlike checkoutHandler.ts/portalHandler.ts (fully self-contained, no
// local imports of their own), this module is deliberately split across
// tables.ts/csv.ts/manifest.ts/zip.ts for testability, so it's the one that
// has to carry this.
import { EXPORT_TABLES } from './tables.ts'
import type { ExportTableSpec } from './tables.ts'
import { csvDataRows, csvHeaderRow } from './csv.ts'
import { buildManifest, slugifyForFilename } from './manifest.ts'
import type { ManifestTableEntry } from './manifest.ts'
import { buildZip, ZipBudgetExceededError } from './zip.ts'
import type { ZipEntry } from './zip.ts'

/**
 * Etapa 7C.1b — sized for Supabase's HOSTED Edge Function runtime, not a
 * generic server: **256 MB memory, 2 seconds CPU per request** (the 7C.1a
 * numbers were only validated against local Docker, which has neither
 * constraint — a real gap this etapa closes). Every table is now read via
 * true keyset pagination (PAGE_SIZE per request, see `fetchPage` below),
 * never one unbounded `select()` — a single 20,000-row/43-column query
 * (7C.1a's `debt_details` worst case) risks the 2s CPU budget on its own,
 * before a single byte of this function's own work even starts.
 *
 * Numeric justification for the three NEW cumulative ceilings (rows was
 * already cumulative in 7C.1a, just tightened here):
 * - `MAX_TOTAL_ROWS = 25,000`: the instructed hosted-safe ceiling. At
 *   `PAGE_SIZE = 500`, that's at most 50 page-fetches total across every
 *   table combined in the worst case — each individually small enough to
 *   comfortably finish inside the 2s/request CPU budget.
 * - `MAX_UNCOMPRESSED_BYTES = 24 MiB`: ÷ 25,000 rows ≈ 1,007 bytes/row
 *   average headroom — generously above this schema's actual widest row
 *   (`debt_details`, 43 columns, realistic finance-app field widths run
 *   well under 300 bytes/row) while still bounding total heap growth for
 *   CSV text to a fraction of the 256 MB ceiling (leaving headroom for the
 *   Deno runtime itself, the PostgREST client, and per-page row objects
 *   before they're serialized and released).
 * - `MAX_ZIP_BYTES = 32 MiB`: intentionally above `MAX_UNCOMPRESSED_BYTES`
 *   (STORED entries add only small fixed per-entry overhead — local +
 *   central-directory headers, a few dozen bytes each — never anywhere
 *   near 8 MiB across ~27 entries) — the two are independent checks
 *   precisely so a future change to one doesn't silently invalidate the
 *   other's own justification.
 *
 * Each bound is checked as soon as it's knowable — per-page, immediately
 * after that page is fetched, well before a whole table (let alone the
 * whole export) has accumulated — so memory never grows past these bounds
 * before the check that would abort it runs; no further page or table is
 * ever fetched once a check trips, and the ZIP is never assembled once any
 * check has failed (`zip.ts`'s own `maxBytes` parameter enforces the last
 * of these — the archive budget — incrementally too, not just after the
 * fact).
 */
/** Per-table cap — kept equal to MAX_TOTAL_ROWS: a single table can never structurally exceed the whole export's own cumulative budget, and the per-table check still fires (and reports) independently, before 26 other tables are ever touched. */
export const MAX_ROWS_PER_TABLE = 25_000
/** Cumulative row cap across all 27 exported tables combined. */
export const MAX_TOTAL_ROWS = 25_000
/** Cumulative uncompressed CSV text cap, in bytes, across every table's file. */
export const MAX_UNCOMPRESSED_BYTES = 24 * 1024 * 1024
/** Final assembled archive cap, in bytes. */
export const MAX_ZIP_BYTES = 32 * 1024 * 1024
/**
 * Rows fetched per PostgREST request. Keyset-paginated (never OFFSET —
 * offset pagination re-scans skipped rows on every page and can skip or
 * duplicate rows under concurrent writes; keyset pagination on a strictly
 * ordered, unique key does neither). 500 (the conservative end of the
 * instructed 500–1,000 range): keeps every single request's own
 * plan/execute/serialize cost small and predictable within the 2s/request
 * CPU budget, even for the widest table.
 */
export const PAGE_SIZE = 500
/**
 * A structural safety net, not the primary bound (MAX_ROWS_PER_TABLE
 * already stops a runaway table at the right row count regardless of page
 * count). Guards against a pathological pagination bug — e.g. a cursor
 * that never advances — turning into a silent infinite loop instead of a
 * clean, fast failure.
 */
export const MAX_PAGES_PER_TABLE = Math.ceil(MAX_ROWS_PER_TABLE / PAGE_SIZE) + 1

export interface AuthenticatedUser {
  id: string
}

export interface OwnerHousehold {
  id: string
  name: string
}

/**
 * Keyset pagination cursor — the (created_at, id) of the last row of the
 * previous page. `null` means "first page". `id` is `undefined` only for
 * `profiles` (scope 'self', excludes `id` from its export columns) — moot
 * in practice, since `profiles` returns at most one row and a cursor is
 * therefore never actually needed there (see `fetchPage`'s own doc
 * comment).
 */
export interface PageCursor {
  createdAt: string
  id: string | undefined
}

export interface ExportHandlerDeps {
  /** Validates the JWT against Supabase Auth and returns the authenticated user, or null if invalid/expired. */
  getUser(jwt: string): Promise<AuthenticatedUser | null>
  /**
   * Resolves the household the caller OWNS, purely from their own user id —
   * never from any client input. Returns null both when the caller has no
   * household at all and when they are a member but not the owner — the
   * two cases are never distinguished in the response (matches
   * checkout-create's `not_owner` convention: this endpoint never reveals
   * whether a household exists to a caller who isn't already its owner).
   */
  getOwnerHousehold(userId: string): Promise<OwnerHousehold | null>
  /**
   * Fetches ONE PAGE of at most `pageSize` rows for one table spec,
   * already scoped per `spec.scope` (household_id / the caller's own id /
   * RLS-only — see tables.ts), ordered by `(created_at, id)` ascending,
   * and strictly AFTER `cursor` (or from the very first row when `cursor`
   * is null) — real keyset pagination, never `OFFSET`. Every
   * `spec.moneyColumns` entry is already cast to text by the query this
   * builds (via `buildSelect(spec)` from tables.ts). This function's only
   * job is running that exact query against a client authenticated as the
   * caller (never `service_role`) — respecting RLS on EVERY page is what
   * makes cross-household isolation real, not an application-level check
   * alone. A returned page shorter than `pageSize` is this table's last
   * page (including an empty array when the table has no more rows).
   */
  fetchPage(
    spec: ExportTableSpec,
    ctx: { userId: string; householdId: string },
    cursor: PageCursor | null,
    pageSize: number,
  ): Promise<Record<string, unknown>[]>
  nowMs(): number
  appVersion: string
}

/** Which of the independent bounds (see the MAX_* constants above) tripped — server-internal detail, never surfaced to the client (which only ever sees a generic `export_too_large`). */
export type ExportLimitKind = 'per_table' | 'total_rows' | 'total_bytes' | 'zip_bytes' | 'too_many_pages'

export type ExportResult =
  | { httpStatus: 401; reason: 'missing_token' | 'invalid_token' }
  | { httpStatus: 403; reason: 'not_owner' }
  | { httpStatus: 413; reason: 'export_too_large'; limit: ExportLimitKind; table?: string }
  | { httpStatus: 200; filename: string; zipBytes: Uint8Array }

/** Bearer token extraction — never any other header/query-string source. */
function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  return match ? (match[1] ?? '').trim() || null : null
}

export async function handleExportHousehold(
  authHeader: string | null,
  deps: ExportHandlerDeps,
): Promise<ExportResult> {
  const token = extractBearerToken(authHeader)
  if (!token) return { httpStatus: 401, reason: 'missing_token' }

  const user = await deps.getUser(token)
  if (!user) return { httpStatus: 401, reason: 'invalid_token' }

  const household = await deps.getOwnerHousehold(user.id)
  if (!household) return { httpStatus: 403, reason: 'not_owner' }

  const zipEntries: ZipEntry[] = []
  const manifestTables: ManifestTableEntry[] = []
  const byteLength = (s: string) => new TextEncoder().encode(s).length
  const ctx = { userId: user.id, householdId: household.id }
  let totalRows = 0
  let totalBytes = 0

  // Fail closed and STOP the instant any check trips — per-page, so a
  // single oversized table (or a single oversized field, via the byte
  // check) is caught within that table's own pagination loop, long before
  // 26 other tables would ever be touched. No further page, and no further
  // table, is ever fetched once a check fails, and the ZIP is never
  // assembled at all — never a partial, silently-truncated export.
  for (const spec of EXPORT_TABLES) {
    let csv = csvHeaderRow(spec.columns)
    let rowCount = 0
    let cursor: PageCursor | null = null
    let pages = 0

    while (true) {
      pages++
      if (pages > MAX_PAGES_PER_TABLE) {
        // Structural safety net (see MAX_PAGES_PER_TABLE's own doc
        // comment) — in practice the per-table row check below always
        // fires first; this exists only to bound a pathological case.
        return { httpStatus: 413, reason: 'export_too_large', limit: 'too_many_pages', table: spec.table }
      }

      const page = await deps.fetchPage(spec, ctx, cursor, PAGE_SIZE)
      rowCount += page.length
      totalRows += page.length
      if (rowCount > MAX_ROWS_PER_TABLE) {
        return { httpStatus: 413, reason: 'export_too_large', limit: 'per_table', table: spec.table }
      }
      if (totalRows > MAX_TOTAL_ROWS) {
        return { httpStatus: 413, reason: 'export_too_large', limit: 'total_rows', table: spec.table }
      }

      // Serialize and fold in THIS page only, then let it go — never holds
      // the full set of a table's raw row objects and its full CSV text
      // simultaneously, only the (much smaller) growing CSV string.
      const pageCsv = csvDataRows(spec.columns, page)
      totalBytes += byteLength(pageCsv)
      if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
        return { httpStatus: 413, reason: 'export_too_large', limit: 'total_bytes', table: spec.table }
      }
      csv += pageCsv

      if (page.length < PAGE_SIZE) break // short page ⇒ this table's last page (possibly the first, possibly empty)

      const lastRow = page[page.length - 1]!
      cursor = {
        createdAt: String(lastRow.created_at),
        id: lastRow.id === undefined ? undefined : String(lastRow.id),
      }
    }

    zipEntries.push({ name: spec.filename, content: csv })
    manifestTables.push({ table: spec.table, filename: spec.filename, rowCount })
  }

  const generatedAt = new Date(deps.nowMs())
  const limits = {
    maxRowsPerTable: MAX_ROWS_PER_TABLE,
    maxTotalRows: MAX_TOTAL_ROWS,
    maxUncompressedBytes: MAX_UNCOMPRESSED_BYTES,
    maxZipBytes: MAX_ZIP_BYTES,
    pageSize: PAGE_SIZE,
  }
  const manifest = buildManifest({
    generatedAt,
    householdName: household.name,
    appVersion: deps.appVersion,
    limits,
    // Etapa 7C.1b — the precise, honest guarantee: this is NOT one
    // transactional snapshot. Each table (and within it, each page) is
    // read independently, in the fixed EXPORT_TABLES order, over
    // potentially many separate requests. A row inserted or edited while
    // the export was already running may appear in a pre- or post-change
    // state depending on exactly when its table's pages were read
    // relative to the write; a newly-inserted row whose created_at sorts
    // BEFORE a page this table has already scanned past could be missed
    // entirely (keyset pagination — see `fetchPage`'s own doc comment —
    // guarantees no duplicates and no gaps for rows that don't move
    // relative to the cursor, not a frozen point-in-time view across
    // concurrent writes). Documented here per docs/data-lifecycle.md
    // rather than silently assumed.
    consistencyNote:
      'Not a single transactional snapshot. Each table is read independently, possibly across multiple pages, while the export runs. Rows changed during generation may reflect their state before or after the change depending on timing.',
    tables: manifestTables,
  })
  // manifest.json first, so a human unzipping by hand sees it before the
  // per-table files.
  zipEntries.unshift({ name: 'manifest.json', content: JSON.stringify(manifest, null, 2) })

  let zipBytes: Uint8Array
  try {
    // maxBytes enforced INCREMENTALLY inside buildZip (zip.ts) — never
    // allocates the final merged buffer for an archive already over
    // budget.
    zipBytes = buildZip(zipEntries, generatedAt, MAX_ZIP_BYTES)
  } catch (e) {
    if (e instanceof ZipBudgetExceededError) {
      return { httpStatus: 413, reason: 'export_too_large', limit: 'zip_bytes' }
    }
    throw e
  }
  if (zipBytes.length > MAX_ZIP_BYTES) {
    // Exact final re-check — the incremental one above is a conservative,
    // early-abort approximation (see buildZip's own doc comment), this is
    // the authoritative byte count. Never returns the oversized archive.
    return { httpStatus: 413, reason: 'export_too_large', limit: 'zip_bytes' }
  }
  const dateStr = generatedAt.toISOString().slice(0, 10)
  // Every path segment here is either a fixed literal or a slugified,
  // filesystem-safe string (slugifyForFilename) — never raw user input,
  // and this is the OUTER filename only, never a ZIP-internal entry path.
  const filename = `moneiro-export-${slugifyForFilename(household.name)}-${dateStr}.zip`

  return { httpStatus: 200, filename, zipBytes }
}
