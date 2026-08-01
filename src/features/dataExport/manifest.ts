/**
 * Etapa 7C.1 — the export manifest, per docs/data-lifecycle.md § 3: format
 * version, generation timestamp (UTC, ISO 8601), row counts per table, and
 * the app/schema version that produced it. Deliberately excludes the
 * household id (an internal identifier, not user-facing data) — the
 * household *name* is fine, it's already the user's own chosen label.
 */

export const EXPORT_FORMAT_VERSION = '1.0'

export interface ManifestTableEntry {
  table: string
  filename: string
  rowCount: number
}

/**
 * Etapa 7C.1a — the exact resource bounds enforced for THIS export, so a
 * human (or a future maintainer) reading a real archive's manifest can see
 * what limits were live, without needing to cross-reference the source at
 * the time it was generated.
 */
export interface ManifestLimits {
  maxRowsPerTable: number
  maxTotalRows: number
  maxUncompressedBytes: number
  maxZipBytes: number
}

export interface ExportManifest {
  formatVersion: string
  generatedAt: string
  householdName: string
  appVersion: string
  limits: ManifestLimits
  tables: ManifestTableEntry[]
}

export function buildManifest(params: {
  generatedAt: Date
  householdName: string
  appVersion: string
  limits: ManifestLimits
  tables: ManifestTableEntry[]
}): ExportManifest {
  return {
    formatVersion: EXPORT_FORMAT_VERSION,
    generatedAt: params.generatedAt.toISOString(),
    householdName: params.householdName,
    appVersion: params.appVersion,
    limits: params.limits,
    tables: params.tables,
  }
}

/**
 * A safe, deterministic filename fragment from the household's own name —
 * never used as a ZIP-internal entry path (only as the outer download
 * filename), so this only needs to be filesystem/URL-safe, not defend
 * against path traversal by itself (exportHandler.ts's fixed internal
 * entry names are what does that).
 */
const COMBINING_DIACRITICS = /[̀-ͯ]/g

export function slugifyForFilename(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(COMBINING_DIACRITICS, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'household'
}
