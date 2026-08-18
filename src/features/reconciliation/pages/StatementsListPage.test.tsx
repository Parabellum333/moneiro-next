import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

/**
 * Premium 1.0 Gate 9b-b — the Statements list CONTAINER.
 *
 * The surface itself is covered by `StatementsListView.test.tsx`; what is
 * tested here is the wiring the container owns: which reads it issues, how it
 * turns Gate 9b-a's bounded results into a display model, and that it hands
 * the view the truncation metadata instead of swallowing it.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: 'en' },
  }),
}))

const navigate = vi.hoisted(() => vi.fn())
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => navigate }
})

const state = vi.hoisted(() => ({
  accounts: {
    data: [
      { id: 'acc-1', name: 'Everyday', is_archived: false },
      { id: 'acc-2', name: 'Card', is_archived: false },
    ] as Record<string, unknown>[],
    isLoading: false,
  },
  imports: {
    rows: [
      {
        id: 'i1',
        account_id: 'acc-1',
        currency: 'RON',
        format: 'csv',
        file_name: 'march.csv',
        status: 'staging',
        period_start: '2026-03-01',
        period_end: '2026-03-31',
        created_at: '2026-03-04T09:00:00Z',
      },
      {
        id: 'i2',
        account_id: 'acc-2',
        currency: 'RON',
        format: 'ofx',
        file_name: null,
        status: 'committed',
        period_start: null,
        period_end: null,
        created_at: '2026-02-04T09:00:00Z',
      },
    ] as Record<string, unknown>[],
    limit: 200,
    loadedCount: 2,
    isTruncated: false,
  },
  importsLoading: false,
  importsError: false,
  counts: {
    rows: [{ import_id: 'i1' }, { import_id: 'i1' }, { import_id: 'i2' }] as { import_id: string }[],
    limit: 5000,
    loadedCount: 3,
    isTruncated: false,
  },
  requestedCountIds: [] as string[],
  requestedImportScope: 'unset' as unknown,
}))

vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => state.accounts,
}))

vi.mock('../useReconciliation', () => ({
  useStatementImports: (accountId?: string | null) => {
    state.requestedImportScope = accountId
    return { data: state.imports, isLoading: state.importsLoading, isError: state.importsError }
  },
  useImportLineCounts: (ids: string[]) => {
    state.requestedCountIds = ids
    return { data: state.counts }
  },
}))

import { StatementsListPage } from './StatementsListPage'

function renderPage() {
  render(
    <MemoryRouter>
      <StatementsListPage />
    </MemoryRouter>,
  )
}

const bodyRow = (n: number) => {
  const row = within(screen.getByRole('table')).getAllByRole('row')[n]
  if (!row) throw new Error(`no row ${n}`)
  return row
}

beforeEach(() => {
  navigate.mockClear()
  state.importsLoading = false
  state.importsError = false
  state.imports = { ...state.imports, isTruncated: false }
  state.counts = { ...state.counts, isTruncated: false }
  state.requestedCountIds = []
  state.requestedImportScope = 'unset'
  state.accounts = {
    data: [
      { id: 'acc-1', name: 'Everyday', is_archived: false },
      { id: 'acc-2', name: 'Card', is_archived: false },
    ],
    isLoading: false,
  }
})

describe('StatementsListPage — the reads it issues', () => {
  it('asks for the household-wide statement list, not one account', () => {
    renderPage()
    expect(state.requestedImportScope).toBeUndefined()
  })

  it('asks for the counts of exactly the imports it renders', () => {
    renderPage()
    expect(state.requestedCountIds).toEqual(['i1', 'i2'])
  })
})

describe('StatementsListPage — the model it builds', () => {
  it('resolves each import account to its real name', () => {
    renderPage()
    expect(within(bodyRow(1)).getByText('Everyday')).toBeInTheDocument()
    expect(within(bodyRow(2)).getByText('Card')).toBeInTheDocument()
  })

  it('renders the stored format upper-cased', () => {
    renderPage()
    expect(within(bodyRow(2)).getByText('OFX')).toBeInTheDocument()
  })

  it('localizes the import date rather than printing the stored timestamp', () => {
    renderPage()
    expect(screen.getByRole('table').textContent ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })

  it('turns the count scan into exact per-import numbers', () => {
    renderPage()
    expect(within(bodyRow(1)).getByText('2')).toBeInTheDocument()
    expect(within(bodyRow(2)).getByText('1')).toBeInTheDocument()
  })
})

describe('StatementsListPage — Gate 9b-a metadata reaches the surface', () => {
  it('passes a capped import list through as a disclosure, quoting the loaded count', () => {
    state.imports = { ...state.imports, isTruncated: true }
    renderPage()
    expect(screen.getByText('reconciliation:bounded.imports:{"count":2}')).toBeInTheDocument()
  })

  it('reports counts it cannot prove as unknown, never as zero', () => {
    state.counts = {
      rows: [{ import_id: 'i1' }, { import_id: 'i1' }],
      limit: 2,
      loadedCount: 2,
      isTruncated: true,
    }
    renderPage()
    expect(screen.getByText('reconciliation:bounded.lineCounts')).toBeInTheDocument()
    expect(within(bodyRow(2)).getByText('reconciliation:bounded.unknownCount')).toBeInTheDocument()
  })
})

describe('StatementsListPage — states and navigation', () => {
  it('shows a loading surface while either read is in flight', () => {
    state.importsLoading = true
    renderPage()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('shows an error surface when the import read failed', () => {
    state.importsError = true
    renderPage()
    expect(screen.getByText('errors:routeErrorTitle')).toBeInTheDocument()
  })

  it('blocks importing when every account is archived', () => {
    state.accounts = { data: [{ id: 'acc-1', name: 'Old', is_archived: true }], isLoading: false }
    renderPage()
    expect(screen.getByRole('button', { name: /actions\.import/ })).toBeDisabled()
  })

  it('navigates to the real import route', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('button', { name: /actions\.import/ }))
    expect(navigate).toHaveBeenCalledWith('/app/money/statements/import')
  })
})
