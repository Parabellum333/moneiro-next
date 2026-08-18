import { describe, expect, it } from 'vitest'
import {
  buildLineViews,
  buildStatementRows,
  exactCount,
  filterLines,
  isoDayOf,
  isTruncationError,
  periodLabel,
  summarizeParsed,
  tallyLines,
  UNKNOWN_COUNT,
} from './statementsModel'
import { isLineOpen, lineMatchesFilter, MAX_LINES } from './statementsContract'
import type { BankStatementImportRow, BankStatementLineRow } from '@/lib/supabase/database.types'

/**
 * Premium 1.0 Gate 9b-b — the Statements display model.
 *
 * These tests are the reason the three surfaces can be reshaped without
 * re-arguing what a row means: what a statement row IS lives here, and the
 * views only draw it.
 */

const imp = (over: Record<string, unknown> & { id: string }): BankStatementImportRow =>
  ({
    household_id: 'h1',
    account_id: 'acc-1',
    currency: 'RON',
    format: 'csv',
    file_name: 'march.csv',
    file_hash: 'abc',
    period_start: '2026-03-01',
    period_end: '2026-03-31',
    statement_opening_balance: '100.00',
    statement_closing_balance: '150.00',
    status: 'staging',
    created_at: '2026-03-04T09:30:00Z',
    ...over,
  }) as unknown as BankStatementImportRow

const line = (over: Record<string, unknown> & { id: string }): BankStatementLineRow =>
  ({
    household_id: 'h1',
    import_id: 'imp-1',
    account_id: 'acc-1',
    external_id: null,
    booking_date: '2026-03-02',
    value_date: null,
    description: 'Grocery store',
    merchant: 'Market',
    reference: null,
    raw_amount: '-128.40',
    balance_delta: '-128.40',
    currency: 'RON',
    balance_after: null,
    fingerprint: 'fp',
    status: 'unmatched',
    ignored_reason: null,
    is_archived: false,
    created_at: '2026-03-04T09:30:00Z',
    ...over,
  }) as unknown as BankStatementLineRow

const rowsFor = (imports: BankStatementImportRow[], over: Partial<Parameters<typeof buildStatementRows>[0]> = {}) =>
  buildStatementRows({
    imports,
    counts: new Map(),
    exactFor: new Set(),
    accountNames: new Map([['acc-1', 'Everyday']]),
    language: 'en',
    ...over,
  })

describe('buildStatementRows', () => {
  it('carries the account, currency, status and an upper-cased format', () => {
    const [row] = rowsFor([imp({ id: 'i1' })])
    expect(row?.accountName).toBe('Everyday')
    expect(row?.currency).toBe('RON')
    expect(row?.status).toBe('staging')
    expect(row?.format).toBe('CSV')
  })

  it('links to the real detail route', () => {
    expect(rowsFor([imp({ id: 'i1' })])[0]?.href).toBe('/app/money/statements/i1')
  })

  it('keeps the ISO day AND a localized label, so a raw date never reaches the screen', () => {
    const [row] = rowsFor([imp({ id: 'i1' })])
    expect(row?.importedOn).toBe('2026-03-04')
    expect(row?.importedLabel).not.toBe('2026-03-04')
    expect(row?.importedLabel).toMatch(/2026/)
  })

  it('preserves the query order rather than re-sorting a capped list', () => {
    const rows = rowsFor([
      imp({ id: 'newest', created_at: '2026-03-04T00:00:00Z' }),
      imp({ id: 'older', created_at: '2026-01-04T00:00:00Z' }),
    ])
    expect(rows.map((r) => r.id)).toEqual(['newest', 'older'])
  })

  it('reports an exact count only for the imports the scan proved', () => {
    const rows = rowsFor([imp({ id: 'i1' }), imp({ id: 'i2' })], {
      counts: new Map([['i1', 7]]),
      exactFor: new Set(['i1']),
    })
    expect(rows[0]?.lineCount).toEqual(exactCount(7))
    expect(rows[1]?.lineCount).toEqual(UNKNOWN_COUNT)
  })

  it('reports an exact zero for a proved-but-empty import, never an unknown', () => {
    const rows = rowsFor([imp({ id: 'i1' })], { counts: new Map(), exactFor: new Set(['i1']) })
    expect(rows[0]?.lineCount).toEqual(exactCount(0))
  })

  it('leaves the account name null rather than inventing one', () => {
    const rows = rowsFor([imp({ id: 'i1', account_id: 'gone' })])
    expect(rows[0]?.accountName).toBeNull()
  })
})

describe('periodLabel', () => {
  it('is null when the file carried no period at all', () => {
    expect(periodLabel(null, null, 'en')).toBeNull()
  })

  it('localizes both ends', () => {
    const label = periodLabel('2026-03-01', '2026-03-31', 'en')
    expect(label).toMatch(/2026/)
    expect(label).not.toMatch(/2026-03-01/)
  })

  it('marks a missing end explicitly instead of dropping it', () => {
    expect(periodLabel('2026-03-01', null, 'en')).toContain('—')
  })
})

describe('isoDayOf', () => {
  it('takes the stored day without a timezone round-trip', () => {
    expect(isoDayOf('2026-03-04T23:45:00Z')).toBe('2026-03-04')
  })

  it('returns an empty string for a missing timestamp instead of throwing', () => {
    expect(isoDayOf(null)).toBe('')
    expect(isoDayOf(undefined)).toBe('')
  })
})

describe('buildLineViews', () => {
  it('keeps the amount an exact decimal STRING, never a number', () => {
    const [view] = buildLineViews([line({ id: 'l1' })], 'en')
    expect(view?.amount).toBe('-128.40')
    expect(typeof view?.amount).toBe('string')
  })

  it('localizes the booking date and keeps the ISO one alongside it', () => {
    const [view] = buildLineViews([line({ id: 'l1' })], 'en')
    expect(view?.bookingOn).toBe('2026-03-02')
    expect(view?.bookingLabel).not.toBe('2026-03-02')
  })

  it('marks suggested as still open — a suggestion is not a decision', () => {
    const [view] = buildLineViews([line({ id: 'l1', status: 'suggested' })], 'en')
    expect(view?.isOpen).toBe(true)
  })
})

describe('tallyLines', () => {
  it('counts open, matched and ignored without double-counting', () => {
    const tally = tallyLines([
      { status: 'unmatched' },
      { status: 'suggested' },
      { status: 'matched' },
      { status: 'created' },
      { status: 'ignored' },
    ])
    expect(tally).toEqual({ total: 5, open: 2, matched: 2, ignored: 1 })
  })

  it('is all zeroes for an empty statement', () => {
    expect(tallyLines([])).toEqual({ total: 0, open: 0, matched: 0, ignored: 0 })
  })
})

describe('filterLines', () => {
  const lines = [
    line({ id: 'a', status: 'unmatched', description: 'Grocery store' }),
    line({ id: 'b', status: 'suggested', description: 'Salary', merchant: null }),
    line({ id: 'c', status: 'matched', description: 'Transport' }),
    line({ id: 'd', status: 'created', description: 'Pharmacy' }),
    line({ id: 'e', status: 'ignored', description: 'Bank fee' }),
  ]

  it('returns everything under "all"', () => {
    expect(filterLines(lines, 'all', '')).toHaveLength(5)
  })

  it('treats suggested as unmatched', () => {
    expect(filterLines(lines, 'unmatched', '').map((l) => l.id)).toEqual(['a', 'b'])
  })

  it('treats created as matched', () => {
    expect(filterLines(lines, 'matched', '').map((l) => l.id)).toEqual(['c', 'd'])
  })

  it('isolates ignored rows', () => {
    expect(filterLines(lines, 'ignored', '').map((l) => l.id)).toEqual(['e'])
  })

  it('searches description, merchant and reference, case-insensitively', () => {
    expect(filterLines(lines, 'all', 'GROCERY').map((l) => l.id)).toEqual(['a'])
    expect(filterLines(lines, 'all', 'market').map((l) => l.id).length).toBeGreaterThan(0)
    expect(
      filterLines([line({ id: 'r', reference: 'INV-9912' })], 'all', 'inv-99').map((l) => l.id),
    ).toEqual(['r'])
  })

  it('never searches the amount — "50" must not silently match -1250.00', () => {
    expect(filterLines([line({ id: 'x', balance_delta: '-1250.00', description: 'Rent' })], 'all', '50')).toEqual([])
  })

  it('combines the filter and the search rather than choosing one', () => {
    expect(filterLines(lines, 'ignored', 'grocery')).toEqual([])
  })

  it('ignores surrounding whitespace in the query', () => {
    expect(filterLines(lines, 'all', '  salary  ').map((l) => l.id)).toEqual(['b'])
  })
})

describe('summarizeParsed', () => {
  it('keeps duplicates and unreadable rows as separate numbers', () => {
    const summary = summarizeParsed({
      validLines: 40,
      errors: [{ row: 3, message: 'bad date' }, { row: 9, message: 'bad amount' }],
      duplicates: 12,
      willImport: 28,
      maxLines: MAX_LINES,
    })
    expect(summary.duplicates).toBe(12)
    expect(summary.invalidLines).toBe(2)
    expect(summary.willImport).toBe(28)
  })

  it('counts every row the parser saw, valid or not', () => {
    const summary = summarizeParsed({
      validLines: 40,
      errors: [{ row: 3, message: 'bad date' }],
      duplicates: 0,
      willImport: 40,
      maxLines: MAX_LINES,
    })
    expect(summary.seenLines).toBe(41)
  })

  it('flags a parse that hit the ceiling', () => {
    const summary = summarizeParsed({
      validLines: MAX_LINES,
      errors: [],
      duplicates: 0,
      willImport: MAX_LINES,
      maxLines: MAX_LINES,
    })
    expect(summary.truncatedByParser).toBe(true)
  })

  it('does not flag a file that merely came close', () => {
    const summary = summarizeParsed({
      validLines: MAX_LINES - 1,
      errors: [],
      duplicates: 0,
      willImport: MAX_LINES - 1,
      maxLines: MAX_LINES,
    })
    expect(summary.truncatedByParser).toBe(false)
  })
})

describe('isTruncationError', () => {
  it('recognizes the parser own ceiling marker', () => {
    expect(
      isTruncationError({ row: MAX_LINES, message: `file exceeds ${MAX_LINES} lines; only the first ${MAX_LINES} were imported` }, MAX_LINES),
    ).toBe(true)
  })

  it('does not mistake a real bad row for it', () => {
    expect(isTruncationError({ row: 12, message: 'unreadable date' }, MAX_LINES)).toBe(false)
    expect(isTruncationError({ row: MAX_LINES, message: 'unreadable date' }, MAX_LINES)).toBe(false)
  })
})

describe('the contract the model depends on', () => {
  it('agrees with lineMatchesFilter about what "open" means', () => {
    for (const status of ['unmatched', 'suggested']) {
      expect(isLineOpen(status)).toBe(true)
      expect(lineMatchesFilter(status, 'unmatched')).toBe(true)
    }
    for (const status of ['matched', 'created', 'ignored']) {
      expect(isLineOpen(status)).toBe(false)
    }
  })
})
