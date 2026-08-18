import { MAX_FILE_BYTES, MAX_LINES } from './parsers/types'
import type { BadgeTone } from '@/components/ui'

/**
 * Premium 1.0 Gate 9b-b — the one place the Statements surfaces agree on their
 * shared vocabulary: lifecycle, wizard steps, and the limits shown to the user.
 *
 * The limits are RE-EXPORTED from the parsers, never restated. If the parser's
 * ceiling ever moves, the copy that promises it moves with it — a UI that
 * advertises a limit the parser does not enforce is a lie with a long half-life.
 */

export { MAX_FILE_BYTES, MAX_LINES }

/** 10 MB, in whole megabytes, for the copy that names it. */
export const MAX_FILE_MEGABYTES = MAX_FILE_BYTES / (1024 * 1024)

/**
 * The import lifecycle, exactly as the database stores it. Nothing here invents
 * a status, and nothing here maps two statuses onto one label.
 *
 *  - `staging`   — imported, no reconciliation linked yet
 *  - `reviewed`  — a draft reconciliation is linked and being worked on
 *  - `committed` — the linked reconciliation is finalized; the import is read-only
 *  - `archived`  — the import has been archived
 */
export const IMPORT_STATUSES = ['staging', 'reviewed', 'committed', 'archived'] as const
export type ImportStatus = (typeof IMPORT_STATUSES)[number]

export function isImportStatus(value: string): value is ImportStatus {
  return (IMPORT_STATUSES as readonly string[]).includes(value)
}

/**
 * Lifecycle → badge tone.
 *
 * Tone is decoration only: every surface that shows a status also shows its
 * TEXT and its plain-language explanation, so the state is never carried by
 * colour alone (WCAG 1.4.1).
 */
export const IMPORT_STATUS_TONE: Record<ImportStatus, BadgeTone> = {
  staging: 'neutral',
  reviewed: 'warning',
  committed: 'positive',
  archived: 'neutral',
}

/**
 * Whether the lifecycle itself makes an import read-only.
 *
 * This mirrors what the database already enforces (`guard_reconciled_transaction`
 * and the completed-reconciliation locks) — it exists so a user is told WHY
 * something is unavailable instead of discovering it through a rejected write.
 * It is a UI explanation of the server's rule, never a replacement for it.
 */
export function isLifecycleReadOnly(status: string): boolean {
  return status === 'committed' || status === 'archived'
}

/**
 * Gate 9b-b.1 — the ONE breakpoint at which the statements table is allowed.
 *
 * V1 switched at `sm` (640px), which put a six-column table into a 768px
 * tablet: the "Imported" column wrapped onto several lines, the action column
 * was too narrow, and the "Open …" link was visibly clipped. A table needs room
 * for every column or it is not a table — so below this width the surface uses
 * the phone's single-link cards instead. Nothing is hidden, no font is shrunk
 * and no column is dropped.
 *
 * `xl` (1280px) is the first width where the six columns fit for real, and the
 * arithmetic has to include the desktop sidebar — leaving it out is how the
 * first attempt landed on `lg`:
 *
 *   1024 − 256 (sidebar) − 32 (start padding) − 104 (FAB gutter, Gate 9a.1)
 *     = 632px of content, against the table's 704px minimum → it does NOT fit,
 *       and the last column ("Open …") is pushed outside the viewport.
 *   1280 − 256 − 32 − 104 = 888px → it fits, with room to spare.
 *
 * Measured, not assumed: the capture audit checks every action's rect against
 * the viewport, which is what caught the 1024px case. A page-level overflow
 * check cannot — the table lives in its own horizontal scroller, so the
 * document never overflows while a column scrolls off screen.
 *
 * This is the same breakpoint Money's master-detail uses (`MONEY_MASTER_DETAIL_QUERY`),
 * for the same reason and after the same correction.
 */
export const STATEMENTS_TABLE_QUERY = '(min-width: 1280px)'
export const STATEMENTS_TABLE_CLASS = 'hidden xl:block'
export const STATEMENTS_CARDS_CLASS = 'flex flex-col gap-3 xl:hidden'

/**
 * The same idea for the import preview: below `sm` the four columns (date,
 * description, direction, amount) cannot all be on screen at once, so each row
 * becomes a card that shows all four together. Above it, the table stays.
 */
export const PREVIEW_TABLE_CLASS = 'hidden sm:block'
export const PREVIEW_CARDS_CLASS = 'flex flex-col gap-2 sm:hidden'

/** The wizard's steps. `map` only exists for CSV, where the mapping is real. */
export const IMPORT_STEPS = ['file', 'map', 'preview', 'confirm'] as const
export type ImportStep = (typeof IMPORT_STEPS)[number]

/** The formats the real parsers accept — the picker must not offer more. */
export const ACCEPTED_FILE_EXTENSIONS = [
  '.csv',
  '.txt',
  '.ofx',
  '.qfx',
  '.qif',
  '.xml',
] as const

export const ACCEPTED_FILE_ACCEPT_ATTRIBUTE = [
  ...ACCEPTED_FILE_EXTENSIONS,
  'text/csv',
  'application/xml',
].join(',')

/** Statement-line statuses, as stored. `suggested` is still an OPEN line. */
export const LINE_STATUSES = ['unmatched', 'suggested', 'matched', 'created', 'ignored'] as const
export type LineStatus = (typeof LINE_STATUSES)[number]

export const LINE_STATUS_TONE: Record<LineStatus, BadgeTone> = {
  unmatched: 'neutral',
  suggested: 'primary',
  matched: 'positive',
  created: 'positive',
  ignored: 'warning',
}

/**
 * The line filters the detail page offers, and which statuses each covers.
 *
 * The grouping is the one the page already used and is kept exactly: a
 * `suggested` line is still UNMATCHED (a suggestion is not a decision), and a
 * `created` line is matched (it was matched to a transaction the line itself
 * created). Renaming or re-grouping these would change what a user believes
 * about their statement.
 */
export const LINE_FILTERS = ['all', 'unmatched', 'matched', 'ignored'] as const
export type LineFilter = (typeof LINE_FILTERS)[number]

export function lineMatchesFilter(status: string, filter: LineFilter): boolean {
  switch (filter) {
    case 'unmatched':
      return status === 'unmatched' || status === 'suggested'
    case 'matched':
      return status === 'matched' || status === 'created'
    case 'ignored':
      return status === 'ignored'
    case 'all':
    default:
      return true
  }
}

/** True when the line still needs a decision — the count the detail header
 *  leads with, and the same predicate `computeLiveReconciliation` blocks on. */
export function isLineOpen(status: string): boolean {
  return status === 'unmatched' || status === 'suggested'
}
