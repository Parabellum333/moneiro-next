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
import { rowsToCsv } from './csv.ts'
import { buildManifest, slugifyForFilename } from './manifest.ts'
import type { ManifestTableEntry } from './manifest.ts'
import { buildZip } from './zip.ts'
import type { ZipEntry } from './zip.ts'

/**
 * Etapa 7C.1a — four independent, cumulative resource bounds, all
 * practical UX/reliability caps rather than legal requirements
 * (docs/data-lifecycle.md § 3/§ 8.5 — "exact threshold is a 7C.1
 * implementation decision"). Each is checked as soon as it's knowable —
 * per-table immediately after that table's fetch, the running totals after
 * folding that table's contribution in — specifically so memory never
 * grows past these bounds before the check that would abort it runs; no
 * table beyond the one that trips a limit is ever fetched, and the ZIP is
 * never assembled at all once any check has failed.
 */
/** Per-table cap (unchanged from 7C.1). */
export const MAX_ROWS_PER_TABLE = 20_000
/** Cumulative row cap across all 27 exported tables combined — deliberately tighter than 27 × MAX_ROWS_PER_TABLE, which would allow an unrealistic worst case. */
export const MAX_TOTAL_ROWS = 200_000
/** Cumulative uncompressed CSV text cap, in bytes, across every table's file. */
export const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024
/** Final assembled archive cap, in bytes — a belt-and-suspenders backstop distinct from the uncompressed check (STORED entries carry only small per-entry header overhead, so this rarely differs from the uncompressed total in practice, but is verified separately). */
export const MAX_ZIP_BYTES = 200 * 1024 * 1024

export interface AuthenticatedUser {
  id: string
}

export interface OwnerHousehold {
  id: string
  name: string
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
   * Fetches up to `limit` rows for one table spec, already scoped per
   * `spec.scope` (household_id / the caller's own id / RLS-only — see
   * tables.ts) and with every `spec.moneyColumns` entry already cast to
   * text by the query this builds (via `buildSelect(spec)` from
   * tables.ts). This function's only job is running that exact query
   * against a client authenticated as the caller (never `service_role`) —
   * respecting RLS is what makes cross-household isolation real, not an
   * application-level check alone.
   */
  fetchTable(spec: ExportTableSpec, ctx: { userId: string; householdId: string }, limit: number): Promise<Record<string, unknown>[]>
  nowMs(): number
  appVersion: string
}

/** Which of the four independent bounds (see the MAX_* constants above) tripped — server-internal detail, never surfaced to the client (which only ever sees a generic `export_too_large`). */
export type ExportLimitKind = 'per_table' | 'total_rows' | 'total_bytes' | 'zip_bytes'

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
  let totalRows = 0
  let totalBytes = 0

  // Fail closed and STOP on the first check that trips — per-table, then
  // the running cumulative-rows and cumulative-bytes totals, evaluated
  // immediately after THIS table's own fetch/serialize and before the next
  // table is ever requested. No table beyond the offending one is fetched,
  // and the ZIP is never assembled at all — never a partial, silently-
  // truncated export.
  for (const spec of EXPORT_TABLES) {
    const rows = await deps.fetchTable(
      spec,
      { userId: user.id, householdId: household.id },
      MAX_ROWS_PER_TABLE + 1,
    )
    if (rows.length > MAX_ROWS_PER_TABLE) {
      return { httpStatus: 413, reason: 'export_too_large', limit: 'per_table', table: spec.table }
    }
    totalRows += rows.length
    if (totalRows > MAX_TOTAL_ROWS) {
      return { httpStatus: 413, reason: 'export_too_large', limit: 'total_rows', table: spec.table }
    }
    const csv = rowsToCsv(spec.columns, rows)
    totalBytes += byteLength(csv)
    if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
      return { httpStatus: 413, reason: 'export_too_large', limit: 'total_bytes', table: spec.table }
    }
    zipEntries.push({ name: spec.filename, content: csv })
    manifestTables.push({ table: spec.table, filename: spec.filename, rowCount: rows.length })
  }

  const generatedAt = new Date(deps.nowMs())
  const limits = {
    maxRowsPerTable: MAX_ROWS_PER_TABLE,
    maxTotalRows: MAX_TOTAL_ROWS,
    maxUncompressedBytes: MAX_UNCOMPRESSED_BYTES,
    maxZipBytes: MAX_ZIP_BYTES,
  }
  const manifest = buildManifest({
    generatedAt,
    householdName: household.name,
    appVersion: deps.appVersion,
    limits,
    tables: manifestTables,
  })
  // manifest.json first, so a human unzipping by hand sees it before the
  // per-table files.
  zipEntries.unshift({ name: 'manifest.json', content: JSON.stringify(manifest, null, 2) })

  const zipBytes = buildZip(zipEntries, generatedAt)
  if (zipBytes.length > MAX_ZIP_BYTES) {
    // A distinct, independently-testable backstop from the uncompressed
    // check above — never returns the oversized archive.
    return { httpStatus: 413, reason: 'export_too_large', limit: 'zip_bytes' }
  }
  const dateStr = generatedAt.toISOString().slice(0, 10)
  // Every path segment here is either a fixed literal or a slugified,
  // filesystem-safe string (slugifyForFilename) — never raw user input,
  // and this is the OUTER filename only, never a ZIP-internal entry path.
  const filename = `moneiro-export-${slugifyForFilename(household.name)}-${dateStr}.zip`

  return { httpStatus: 200, filename, zipBytes }
}
