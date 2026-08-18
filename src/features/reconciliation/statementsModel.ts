import { formatIsoDate } from '@/i18n/format'
import { isLineOpen, lineMatchesFilter } from './statementsContract'
import type { LineFilter } from './statementsContract'
import type { BankStatementImportRow, BankStatementLineRow } from '@/lib/supabase/database.types'

/**
 * Premium 1.0 Gate 9b-b — the pure display model behind the Statements
 * surfaces.
 *
 * Everything here is a total function of its inputs: no hooks, no queries, no
 * `Date.now()`, no locale guessing. The views render what these return, and
 * the tests assert on these rather than on markup, which is why the surfaces
 * can be reshaped without re-deriving what a row MEANS.
 *
 * Two rules are enforced by construction rather than by convention:
 *
 *  1. **A count is either exact or unknown.** `lineCount` is a discriminated
 *     union, so a caller physically cannot render a partial number as a total.
 *  2. **Dates are values, not strings.** Rows carry the ISO day and the
 *     formatted label together, so a surface can sort on one and show the
 *     other, and a raw `YYYY-MM-DD` can never reach the screen by accident.
 */

/** A count the scan proved, or an honest admission that it did not. */
export type LineCount = { kind: 'exact'; value: number } | { kind: 'unknown' }

export const UNKNOWN_COUNT: LineCount = { kind: 'unknown' }

export function exactCount(value: number): LineCount {
  return { kind: 'exact', value }
}

export interface StatementRow {
  id: string
  /** Where opening this statement leads. */
  href: string
  accountId: string
  /** The account's name, or null when the account list has not resolved. */
  accountName: string | null
  currency: string
  /** Upper-cased for display: the model stores `csv`, the UI shows `CSV`. */
  format: string
  fileName: string | null
  /** The import's own creation day, ISO — for ordering and for tests. */
  importedOn: string
  /** The same day, formatted for the reader's locale. */
  importedLabel: string
  status: string
  lineCount: LineCount
  periodLabel: string | null
}

export interface StatementRowsInput {
  imports: BankStatementImportRow[]
  /** `import_id` → number of rows the scan counted. */
  counts: Map<string, number>
  /** The imports whose count the scan finished; everything else is unknown. */
  exactFor: Set<string>
  /** `account_id` → display name. */
  accountNames: Map<string, string>
  language: string
}

/**
 * Turns raw import rows into what the list renders.
 *
 * The order is the query's order (newest first) — this never re-sorts, because
 * a capped list that the client reorders would show a different "most recent"
 * than the one the cap kept.
 */
export function buildStatementRows(input: StatementRowsInput): StatementRow[] {
  const { imports, counts, exactFor, accountNames, language } = input
  return imports.map((imp) => {
    const day = isoDayOf(imp.created_at)
    return {
      id: imp.id,
      href: `/app/money/statements/${imp.id}`,
      accountId: imp.account_id,
      accountName: accountNames.get(imp.account_id) ?? null,
      currency: imp.currency,
      format: String(imp.format).toUpperCase(),
      fileName: imp.file_name,
      importedOn: day,
      importedLabel: formatIsoDate(day, language),
      status: imp.status,
      lineCount: exactFor.has(imp.id) ? exactCount(counts.get(imp.id) ?? 0) : UNKNOWN_COUNT,
      periodLabel: periodLabel(imp.period_start, imp.period_end, language),
    }
  })
}

/** `2026-03-01 → 2026-03-31`, localized, or null when the file carried no period. */
export function periodLabel(start: string | null, end: string | null, language: string): string | null {
  if (!start && !end) return null
  const from = start ? formatIsoDate(start, language) : '—'
  const to = end ? formatIsoDate(end, language) : '—'
  return `${from} – ${to}`
}

/**
 * The ISO day of a timestamp, without a timezone round-trip: the stored value
 * is already `YYYY-MM-DD…`, and slicing it cannot shift the day.
 *
 * A missing timestamp yields an empty string rather than throwing —
 * `formatIsoDate('')` is `''`, so a row with no date renders blank instead of
 * taking the page down.
 */
export function isoDayOf(timestamp: string | null | undefined): string {
  return timestamp ? timestamp.slice(0, 10) : ''
}

export interface StatementLineView {
  id: string
  status: string
  /** Signed, exact decimal string — never a number, never pre-formatted. */
  amount: string
  currency: string
  bookingOn: string
  bookingLabel: string
  description: string
  merchant: string | null
  reference: string | null
  isOpen: boolean
  ignoredReason: string | null
}

export function buildLineViews(lines: BankStatementLineRow[], language: string): StatementLineView[] {
  return lines.map((line) => ({
    id: line.id,
    status: line.status,
    amount: String(line.balance_delta),
    currency: line.currency,
    bookingOn: line.booking_date,
    bookingLabel: formatIsoDate(line.booking_date, language),
    description: line.description,
    merchant: line.merchant,
    reference: line.reference,
    isOpen: isLineOpen(line.status),
    ignoredReason: line.ignored_reason,
  }))
}

/** How many lines sit in each status, plus how many still need a decision. */
export interface LineTally {
  total: number
  open: number
  matched: number
  ignored: number
}

export function tallyLines(lines: { status: string }[]): LineTally {
  let open = 0
  let matched = 0
  let ignored = 0
  for (const line of lines) {
    if (isLineOpen(line.status)) open += 1
    else if (line.status === 'ignored') ignored += 1
    else matched += 1
  }
  return { total: lines.length, open, matched, ignored }
}

/**
 * Applies the detail page's filter and free-text search.
 *
 * Search covers description, merchant and reference — the three fields a bank
 * actually puts a recognizable name in — and is case-insensitive. It never
 * searches the amount: a user typing "50" means text, and silently matching
 * `-1250.00` would be a worse answer than none.
 */
export function filterLines<T extends { status: string; description: string; merchant: string | null; reference: string | null }>(
  lines: T[],
  filter: LineFilter,
  search: string,
): T[] {
  const query = search.trim().toLowerCase()
  return lines.filter((line) => {
    if (!lineMatchesFilter(line.status, filter)) return false
    if (query === '') return true
    return (
      line.description.toLowerCase().includes(query) ||
      (line.merchant ?? '').toLowerCase().includes(query) ||
      (line.reference ?? '').toLowerCase().includes(query)
    )
  })
}

/**
 * What the wizard promises about a parsed file, in one place.
 *
 * `truncatedByParser` is the honest half: `enforceLineLimit` caps a file at
 * `MAX_LINES` and records a file-level error saying so. When that happened the
 * wizard must not present `lines.length` as "the file's transactions" — it is
 * the first `MAX_LINES` of them.
 */
export interface ParsedSummary {
  /** Rows the parser accepted. */
  validLines: number
  /** Rows the parser rejected, each with a reason. */
  invalidLines: number
  /** Rows the parser saw at all — valid plus rejected. */
  seenLines: number
  /** Already stored for this account, so they will be skipped. */
  duplicates: number
  /** What committing would actually insert. */
  willImport: number
  /** True when the file was longer than the parser's ceiling. */
  truncatedByParser: boolean
}

export function summarizeParsed(input: {
  validLines: number
  errors: { row: number; message: string }[]
  duplicates: number
  willImport: number
  maxLines: number
}): ParsedSummary {
  return {
    validLines: input.validLines,
    invalidLines: input.errors.length,
    seenLines: input.validLines + input.errors.length,
    duplicates: input.duplicates,
    willImport: input.willImport,
    truncatedByParser: input.validLines >= input.maxLines,
  }
}

/**
 * Splits parse errors into the two things a user must not confuse.
 *
 * A DUPLICATE is a row that is fine and already stored. An INVALID row is one
 * the parser could not read at all. They are counted separately, presented
 * separately, and neither is ever folded into the other's number.
 */
export function isTruncationError(error: { row: number; message: string }, maxLines: number): boolean {
  return error.row === maxLines && error.message.includes('exceeds')
}
