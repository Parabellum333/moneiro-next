/**
 * Gate 47 — Tax Organizer framework types (scaffolding for Gate 48+ packs).
 *
 * Draft-safe by construction: jurisdictions carry codes and display names,
 * sources carry bibliographic metadata. No rates, thresholds, formulas,
 * filing claims, or advice live here or anywhere in this feature — that
 * content stays AWAITING_OWNER_LEGAL and `taxBoundary.test.ts` fails the
 * suite if it ever appears.
 */

export type TaxPackStatus = 'draft' | 'review' | 'effective'

export interface TaxJurisdiction {
  code: string
  name: string
  status: TaxPackStatus
  version: number
}

export interface TaxSource {
  id: string
  jurisdictionCode: string
  title: string
  publisher: string
  url: string | null
  accessedOn: string | null
  version: number
  status: TaxPackStatus
}

/** Gate 48 — a per-jurisdiction-year organizer. Structural rows only. */
export interface TaxPack {
  id: string
  jurisdictionCode: string
  taxYear: number
  status: TaxPackStatus
  version: number
}

/** Gate 49 — organizer workflow only. Never a computed legal class. */
export type TaxReviewState = 'unknown' | 'reviewed' | 'overridden'

export function storedReviewState(stored: TaxReviewState | null): TaxReviewState {
  return stored ?? 'unknown'
}

/** Gate 50 — versioned snapshot header. Content hash makes rebuilds comparable. */
export interface TaxExportManifest {
  id: string
  householdId: string
  packId: string
  version: number
  contentSha256: string
  itemCount: number
}
