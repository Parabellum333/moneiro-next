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
 * A practical UX/reliability cap, not a legal requirement
 * (docs/data-lifecycle.md § 3/§ 8.5 — "exact threshold is a 7C.1
 * implementation decision"). Chosen generously: even a household several
 * years old, entering multiple transactions a day, stays well under this
 * per table. Exceeding it fails the whole export closed (§ below) rather
 * than silently truncating any table.
 */
export const MAX_ROWS_PER_TABLE = 20_000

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

export type ExportResult =
  | { httpStatus: 401; reason: 'missing_token' | 'invalid_token' }
  | { httpStatus: 403; reason: 'not_owner' }
  | { httpStatus: 413; reason: 'export_too_large'; table: string }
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

  // Fail closed and STOP on the first oversized table — never a partial,
  // silently-truncated export.
  for (const spec of EXPORT_TABLES) {
    const rows = await deps.fetchTable(
      spec,
      { userId: user.id, householdId: household.id },
      MAX_ROWS_PER_TABLE + 1,
    )
    if (rows.length > MAX_ROWS_PER_TABLE) {
      return { httpStatus: 413, reason: 'export_too_large', table: spec.table }
    }
    zipEntries.push({ name: spec.filename, content: rowsToCsv(spec.columns, rows) })
    manifestTables.push({ table: spec.table, filename: spec.filename, rowCount: rows.length })
  }

  const generatedAt = new Date(deps.nowMs())
  const manifest = buildManifest({
    generatedAt,
    householdName: household.name,
    appVersion: deps.appVersion,
    tables: manifestTables,
  })
  // manifest.json first, so a human unzipping by hand sees it before the
  // per-table files.
  zipEntries.unshift({ name: 'manifest.json', content: JSON.stringify(manifest, null, 2) })

  const zipBytes = buildZip(zipEntries, generatedAt)
  const dateStr = generatedAt.toISOString().slice(0, 10)
  // Every path segment here is either a fixed literal or a slugified,
  // filesystem-safe string (slugifyForFilename) — never raw user input,
  // and this is the OUTER filename only, never a ZIP-internal entry path.
  const filename = `moneiro-export-${slugifyForFilename(household.name)}-${dateStr}.zip`

  return { httpStatus: 200, filename, zipBytes }
}
