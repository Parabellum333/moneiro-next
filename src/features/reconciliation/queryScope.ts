/**
 * Premium 1.0 Gate 9b-a — bounded, scoped reads for Statements and
 * Reconciliation.
 *
 * Finding F-9b-1: every list in `reconciliationService` was household-wide and
 * unbounded, with the relevant narrowing done in the client. Reconciling one
 * account loaded every statement line and every transaction effect in the
 * household — at the parser's own 50 000-line ceiling that is a real payload,
 * memory and latency problem.
 *
 * This module holds the two things that fix it, in one place so they can be
 * asserted rather than restated:
 *
 *  1. the explicit per-list caps, and
 *  2. `BoundedList`, which makes truncation IMPOSSIBLE TO HIDE.
 *
 * The caps are display/working-set caps only. Nothing here changes a financial
 * result: every RPC (`confirm_statement_match`,
 * `complete_account_reconciliation`, …) computes from the database, never from
 * what the client happened to load.
 */

/**
 * A page of rows plus the honest metadata about it.
 *
 * `rows` never exceeds `limit`. `isTruncated` is derived from a real
 * `limit + 1` sentinel row — the query asks for one more than it returns, so
 * "there is more" is measured, never guessed, and a set that fits exactly is
 * never reported as truncated.
 */
export interface BoundedList<T> {
  rows: T[]
  /** The cap that was applied. */
  limit: number
  /** `rows.length` — how many were actually returned. */
  loadedCount: number
  /** True when at least one further row exists beyond `limit`. */
  isTruncated: boolean
}

/**
 * Splits a `limit + 1` result into the page and its truncation flag.
 *
 * Always call the query with `limit + 1` rows requested; this drops the
 * sentinel. Passing exactly `limit` rows yields `isTruncated: false`, which is
 * correct: the sentinel is what proves there is more.
 */
export function bounded<T>(rowsPlusSentinel: T[], limit: number): BoundedList<T> {
  const isTruncated = rowsPlusSentinel.length > limit
  const rows = isTruncated ? rowsPlusSentinel.slice(0, limit) : rowsPlusSentinel
  return { rows, limit, loadedCount: rows.length, isTruncated }
}

/** An empty page, for the `enabled: false` / not-yet-loaded case. */
export function emptyBounded<T>(limit: number): BoundedList<T> {
  return { rows: [], limit, loadedCount: 0, isTruncated: false }
}

/** True when any of the given pages hit its cap — i.e. a derived total
 *  computed from them cannot be presented as complete. */
export function anyTruncated(...lists: (BoundedList<unknown> | undefined)[]): boolean {
  return lists.some((list) => list?.isTruncated === true)
}

/**
 * The caps, chosen per list from what its consumer actually renders — never a
 * single blanket number.
 *
 * They are deliberately generous relative to real usage and deliberately far
 * below the 50 000-line parser ceiling: the point is to bound the worst case,
 * not to ration the normal one.
 */
export const RECON_LIMITS = {
  /** Statement imports for the whole household — one row per imported file. */
  imports: 200,
  /** Statement lines, scoped to one import or one account. */
  lines: 500,
  /** Proposed/confirmed matches, scoped to one account. */
  matches: 500,
  /** Candidate transaction effects, scoped to one account. */
  effects: 1000,
  /** Reconciliations, scoped to one account (or the household on a list). */
  reconciliations: 200,
  /** Snapshotted items of completed reconciliations. */
  items: 500,
  /** Audit events, newest first. */
  audit: 200,
  /** Single-column scan behind the statements list's per-import line count. */
  lineCounts: 5000,
  /** Single-column scan of one account's dedup fingerprints. */
  fingerprints: 5000,
} as const

/** Per-import line counts, with the ones the scan can PROVE separated from the
 *  ones it cannot. */
export interface ImportLineCounts {
  /** `import_id` → number of non-archived lines seen by the scan. */
  counts: Map<string, number>
  /** Imports whose count is exact. Everything else must be shown as unknown. */
  exactFor: Set<string>
}

/**
 * Turns the bounded `import_id` scan into counts.
 *
 * The scan is ordered by `import_id`, so when it is truncated it is complete
 * for every import that sorts strictly before the last one it reached, and
 * incomplete for that one and for every import after it. Those are reported as
 * unknown rather than as a number that is quietly too small.
 *
 * `requestedIds` is the set of imports on screen; an id the scan never returned
 * has zero lines when the scan finished, and an unknown count when it did not.
 */
export function lineCountsByImport(
  scan: BoundedList<{ import_id: string }>,
  requestedIds: string[],
): ImportLineCounts {
  const counts = new Map<string, number>()
  for (const row of scan.rows) counts.set(row.import_id, (counts.get(row.import_id) ?? 0) + 1)

  if (!scan.isTruncated) {
    const exactFor = new Set(requestedIds)
    for (const id of requestedIds) if (!counts.has(id)) counts.set(id, 0)
    return { counts, exactFor }
  }

  const lastSeen = scan.rows[scan.rows.length - 1]?.import_id
  const exactFor = new Set<string>()
  if (lastSeen != null) {
    for (const id of requestedIds) if (id < lastSeen) exactFor.add(id)
    for (const id of requestedIds) if (exactFor.has(id) && !counts.has(id)) counts.set(id, 0)
  }
  return { counts, exactFor }
}
