import { describe, expect, it } from 'vitest'
import { buildStatementRows, isoDayOf, periodLabel } from './statementsModel'
import { formatIsoDate } from '@/i18n/format'
import type { BankStatementImportRow } from '@/lib/supabase/database.types'

/**
 * Premium 1.0 Gate 9b-b.1 — dates are localized, in both locales.
 *
 * V1's preview showed `4 Mar 2026`, `4 Feb 2026`, `5 Jan 2026` and
 * `30 Dec 2025` inside a Romanian interface: English month names, because the
 * dev fixtures carried pre-formatted English strings instead of ISO values.
 *
 * The production path was already correct — `formatIsoDate` delegates to `Intl`
 * — but nothing proved it per locale, so nothing caught the fixtures lying.
 * These tests pin both locales against the real formatter, so a regression in
 * either the helper or a call site fails here first.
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

const rowsFor = (language: string, imports: BankStatementImportRow[]) =>
  buildStatementRows({
    imports,
    counts: new Map(),
    exactFor: new Set(),
    accountNames: new Map([['acc-1', 'Everyday']]),
    language,
  })

/** The four dates V1 got wrong. */
const V1_DATES = ['2026-03-04', '2026-02-04', '2026-01-05', '2025-12-30'] as const

/** Every English month abbreviation, as V1 leaked them. */
const ENGLISH_MONTHS = /\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\b/

describe('Romanian never shows an English month', () => {
  it.each(V1_DATES)('%s renders with a Romanian month name', (day) => {
    const label = formatIsoDate(day, 'ro')
    expect(label).not.toMatch(ENGLISH_MONTHS)
    expect(label).not.toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('renders the exact months V1 got wrong, in Romanian', () => {
    // Asserted against `Intl` itself rather than against a hard-coded string,
    // so the test tracks the platform's own Romanian data instead of freezing
    // one ICU version's abbreviation.
    for (const day of V1_DATES) {
      const [year, month, date] = day.split('-')
      const expected = new Intl.DateTimeFormat('ro', {
        dateStyle: 'medium',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(Number(year), Number(month) - 1, Number(date))))
      expect(formatIsoDate(day, 'ro')).toBe(expected)
    }
  })

  it('carries through to a whole statement row', () => {
    const [row] = rowsFor('ro', [imp({ id: 'i1' })])
    expect(row?.importedLabel).not.toMatch(ENGLISH_MONTHS)
    expect(row?.periodLabel).not.toMatch(ENGLISH_MONTHS)
  })

  it('localizes both ends of a period range', () => {
    const label = periodLabel('2026-01-01', '2026-02-28', 'ro') ?? ''
    expect(label).not.toMatch(ENGLISH_MONTHS)
    expect(label.split('–')).toHaveLength(2)
  })
})

describe('English renders the English form of the same day', () => {
  it.each(V1_DATES)('%s matches Intl for en', (day) => {
    const [year, month, date] = day.split('-')
    const expected = new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(Number(year), Number(month) - 1, Number(date))))
    expect(formatIsoDate(day, 'en')).toBe(expected)
  })

  it('differs from the Romanian rendering — the locale is really applied', () => {
    expect(formatIsoDate('2026-01-05', 'en')).not.toBe(formatIsoDate('2026-01-05', 'ro'))
  })
})

describe('the stored value is never touched', () => {
  it('keeps the ISO day alongside the label, unchanged', () => {
    const [row] = rowsFor('ro', [imp({ id: 'i1' })])
    expect(row?.importedOn).toBe('2026-03-04')
  })

  it('takes the day from the timestamp without a timezone shift, in either locale', () => {
    // 23:45Z would roll into the next day under a local-time round-trip.
    const late = imp({ id: 'i1', created_at: '2026-03-04T23:45:00Z' })
    expect(isoDayOf(String(late.created_at))).toBe('2026-03-04')
    for (const language of ['ro', 'en']) {
      const [row] = rowsFor(language, [late])
      expect(row?.importedOn).toBe('2026-03-04')
      expect(row?.importedLabel).toContain('2026')
    }
  })

  it('sorts on the ISO day, never on the localized label', () => {
    const rows = rowsFor('ro', [
      imp({ id: 'newer', created_at: '2026-03-04T00:00:00Z' }),
      imp({ id: 'older', created_at: '2026-01-05T00:00:00Z' }),
    ])
    // The model preserves the query order; the ISO days remain comparable.
    expect(rows.map((row) => row.importedOn)).toEqual(['2026-03-04', '2026-01-05'])
    expect(rows[0]!.importedOn > rows[1]!.importedOn).toBe(true)
  })
})

describe('the dev fixtures carry ISO values, not pre-formatted labels', () => {
  it('never hard-codes a formatted month', async () => {
    const source = await import('node:fs').then(({ readFileSync }) =>
      readFileSync('src/features/dev/statementFixtures.ts', 'utf8'),
    )
    expect(source).not.toMatch(/'\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}'/)
    expect(source).not.toContain('importedLabel')
    expect(source).not.toContain('bookingLabel')
    expect(source).not.toContain('amountLabel')
  })

  it('has the harness build its rows with the real model and formatters', async () => {
    const source = await import('node:fs').then(({ readFileSync }) =>
      readFileSync('src/features/dev/AppShellPreviewHarness.tsx', 'utf8'),
    )
    expect(source).toContain('buildStatementRows')
    expect(source).toContain('formatIsoDate')
    expect(source).toContain('formatMoney')
  })
})
