import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * Premium 1.0 Gate 9b-a — the statements list used to compute its per-import
 * row count by loading EVERY statement line in the household (finding F-9b-1).
 *
 * It now runs a single-column scan restricted to the imports on screen. These
 * tests hold the two things that make it acceptable: the count is still right
 * when the scan finished, and when it did not, the page says "unknown" instead
 * of a number that would be quietly too small.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, opts?: Record<string, unknown>) => (opts ? `${k}:${JSON.stringify(opts)}` : k),
    i18n: { language: 'en' },
  }),
}))

vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: [{ id: 'a1', name: 'Everyday' }] }),
}))

const state = vi.hoisted(() => ({
  imports: {
    rows: [
      { id: 'i1', account_id: 'a1', format: 'csv', status: 'staging', created_at: '2026-03-02T00:00:00Z' },
      { id: 'i2', account_id: 'a1', format: 'csv', status: 'committed', created_at: '2026-03-01T00:00:00Z' },
    ] as Record<string, unknown>[],
    limit: 200,
    loadedCount: 2,
    isTruncated: false,
  },
  counts: {
    rows: [{ import_id: 'i1' }, { import_id: 'i1' }, { import_id: 'i2' }] as { import_id: string }[],
    limit: 5000,
    loadedCount: 3,
    isTruncated: false,
  },
  requested: [] as string[],
}))

vi.mock('../useReconciliation', () => ({
  useStatementImports: () => ({ data: state.imports, isLoading: false }),
  useImportLineCounts: (ids: string[]) => {
    state.requested = ids
    return { data: state.counts }
  },
}))

import { StatementsListPage } from './StatementsListPage'

function renderPage() {
  return render(
    <MemoryRouter>
      <StatementsListPage />
    </MemoryRouter>,
  )
}

/** The desktop table is the surface that carries the numeric count column. */
const table = () => screen.getByRole('table')

/** Body row `n` of the desktop table (row 0 is the header). */
const bodyRow = (n: number) => {
  const row = within(table()).getAllByRole('row')[n]
  if (!row) throw new Error(`no row ${n}`)
  return row
}

beforeEach(() => {
  state.imports = {
    rows: [
      { id: 'i1', account_id: 'a1', format: 'csv', status: 'staging', created_at: '2026-03-02T00:00:00Z' },
      { id: 'i2', account_id: 'a1', format: 'csv', status: 'committed', created_at: '2026-03-01T00:00:00Z' },
    ],
    limit: 200,
    loadedCount: 2,
    isTruncated: false,
  }
  state.counts = {
    rows: [{ import_id: 'i1' }, { import_id: 'i1' }, { import_id: 'i2' }],
    limit: 5000,
    loadedCount: 3,
    isTruncated: false,
  }
  state.requested = []
})

describe('StatementsListPage — the count scan is scoped to what is on screen', () => {
  it('asks for the counts of exactly the imports it renders', () => {
    renderPage()
    expect(state.requested).toEqual(['i1', 'i2'])
  })

  it('shows the exact count per import when the scan finished', () => {
    renderPage()
    expect(within(bodyRow(1)).getByText('2')).toBeInTheDocument()
    expect(within(bodyRow(2)).getByText('1')).toBeInTheDocument()
  })

  it('shows an exact zero for an import with no rows', () => {
    state.counts = { rows: [{ import_id: 'i1' }], limit: 5000, loadedCount: 1, isTruncated: false }
    renderPage()
    expect(within(bodyRow(2)).getByText('0')).toBeInTheDocument()
  })
})

describe('StatementsListPage — truncation is disclosed, never absorbed', () => {
  it('says nothing extra when both reads were complete', () => {
    renderPage()
    expect(screen.queryByText(/reconciliation:bounded\.lineCounts/)).toBeNull()
    expect(screen.queryByText(/reconciliation:bounded\.imports/)).toBeNull()
  })

  it('states that only the most recent statements are listed when the import read was capped', () => {
    state.imports = { ...state.imports, isTruncated: true }
    renderPage()
    expect(screen.getByText(/reconciliation:bounded\.imports/)).toBeInTheDocument()
  })

  it('reports the counts it could not finish as unknown, not as a smaller number', () => {
    // Ordered by import_id, the scan stopped inside 'i2'.
    state.counts = {
      rows: [{ import_id: 'i1' }, { import_id: 'i1' }, { import_id: 'i2' }],
      limit: 3,
      loadedCount: 3,
      isTruncated: true,
    }
    renderPage()
    expect(within(bodyRow(1)).getByText('2')).toBeInTheDocument()
    expect(within(bodyRow(2)).getByText('reconciliation:bounded.unknownCount')).toBeInTheDocument()
    expect(screen.getByText(/reconciliation:bounded\.lineCounts/)).toBeInTheDocument()
  })
})
