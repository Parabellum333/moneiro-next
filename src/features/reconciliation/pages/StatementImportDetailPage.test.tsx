import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

/**
 * Premium 1.0 Gate 9b-b — the statement detail CONTAINER.
 *
 * What is tested here is the wiring only: the reads it issues and the scope it
 * gives them (Gate 9b-a), the tally and filtering it derives, and the lock it
 * hands each line. The surface itself lives in `StatementDetailView.test.tsx`.
 *
 * **F-9b-2 stays open.** `ignoreLine`/`restoreLine` still write the line status
 * straight through PostgREST instead of an RPC. Gate 9b-b did not change that
 * contract and does not claim it fixed; the ignore/restore controls are tested
 * here as the EXISTING behaviour, and the finding is deferred to Gate 11.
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
  return { ...actual, useParams: () => ({ importId: 'imp1' }), useNavigate: () => navigate }
})

const line = (over: Record<string, unknown> & { id: string }) => ({
  household_id: 'h1',
  import_id: 'imp1',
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
  fingerprint: `fp-${over.id}`,
  status: 'unmatched',
  ignored_reason: null,
  is_archived: false,
  created_at: '2026-03-04T09:00:00Z',
  ...over,
})

const state = vi.hoisted(() => ({
  imp: {
    id: 'imp1',
    account_id: 'acc-1',
    currency: 'RON',
    format: 'csv',
    file_name: 'march.csv',
    status: 'staging',
    period_start: '2026-03-01',
    period_end: '2026-03-31',
    statement_opening_balance: '8200.00',
    statement_closing_balance: '8420.50',
    created_at: '2026-03-04T09:00:00Z',
  } as Record<string, unknown> | null,
  importLoading: false,
  importError: false,
  lines: [] as Record<string, unknown>[],
  linesTruncated: false,
  matchesTruncated: false,
  effectsTruncated: false,
  scope: {} as Record<string, unknown>,
}))

// The real `StatementLineItem` mounts the real create/ignore/split modals,
// which reach further into finance. Only the four reads this page depends on
// are replaced; everything else stays the real module, so the container really
// does render the production component tree.
vi.mock('@/features/finance/useFinance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/finance/useFinance')>()
  return {
    ...actual,
    useHousehold: () => ({ data: 'h1' }),
    useAccounts: () => ({ data: [{ id: 'acc-1', name: 'Everyday', currency: 'RON', is_liability: false }] }),
    useCategories: () => ({ data: [] }),
    useTransactions: () => ({ data: [] }),
  }
})

vi.mock('../useReconciliation', () => {
  const empty = { rows: [], limit: 500, loadedCount: 0, isTruncated: false }
  return {
    useStatementImport: (importId?: string | null) => {
      state.scope.importQueryId = importId
      return { data: state.imp, isLoading: state.importLoading, isError: state.importError }
    },
    useStatementLines: (scope: { importId?: string }) => {
      state.scope.lines = scope
      return {
        data: { rows: state.lines, limit: 500, loadedCount: state.lines.length, isTruncated: state.linesTruncated },
        isLoading: false,
        isError: false,
      }
    },
    useStatementMatches: (accountId?: string | null) => {
      state.scope.matches = accountId
      return { data: { ...empty, isTruncated: state.matchesTruncated } }
    },
    useTransactionEffects: (accountId?: string | null) => {
      state.scope.effects = accountId
      return { data: { ...empty, isTruncated: state.effectsTruncated } }
    },
    useReconciliations: (accountId?: string | null) => {
      state.scope.reconciliations = accountId
      return { data: empty }
    },
    useReconciliationItems: (accountId?: string | null) => {
      state.scope.items = accountId
      return { data: empty }
    },
    // Mutation hooks used by the real StatementLineItem.
    useProposeMatch: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useConfirmMatch: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useUnconfirmMatch: () => ({ mutate: vi.fn(), isPending: false }),
    useRestoreLine: () => ({ mutate: vi.fn(), isPending: false }),
    useConfirmAllocations: () => ({ mutate: vi.fn(), isPending: false }),
    useIgnoreLine: () => ({ mutate: vi.fn(), isPending: false }),
    useCreateTransactionFromLine: () => ({ mutateAsync: vi.fn(), isPending: false }),
  }
})

// The line item's create flow reaches the auth context and the entitlement
// gate; both are stubbed so no provider tree and no query are needed.
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}))
vi.mock('@/features/billing/usePlanLimitGate', () => ({
  usePlanLimitGate: () => ({
    checkActiveCount: () => true,
    handleError: () => false,
    dialogProps: null,
  }),
}))

import { StatementImportDetailPage } from './StatementImportDetailPage'

function renderPage() {
  // The real line item reaches the entitlement gate through the real account
  // wizard, so a client must exist — no query is issued by these fixtures.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/app/money/statements/imp1']}>
        <StatementImportDetailPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  navigate.mockClear()
  state.imp = {
    id: 'imp1',
    account_id: 'acc-1',
    currency: 'RON',
    format: 'csv',
    file_name: 'march.csv',
    status: 'staging',
    period_start: '2026-03-01',
    period_end: '2026-03-31',
    statement_opening_balance: '8200.00',
    statement_closing_balance: '8420.50',
    created_at: '2026-03-04T09:00:00Z',
  }
  state.importLoading = false
  state.importError = false
  state.linesTruncated = false
  state.matchesTruncated = false
  state.effectsTruncated = false
  state.scope = {}
  state.lines = [
    line({ id: 'l1' }),
    line({ id: 'l2', status: 'suggested', description: 'Salary', merchant: null }),
    line({ id: 'l3', status: 'matched', description: 'Transport' }),
    line({ id: 'l4', status: 'ignored', description: 'Bank fee', ignored_reason: 'Recorded manually' }),
  ]
})

describe('StatementImportDetailPage — every read is scoped (Gate 9b-a)', () => {
  it('fetches the import by id rather than scanning the capped list', () => {
    renderPage()
    expect(state.scope.importQueryId).toBe('imp1')
  })

  it('scopes the lines to this import', () => {
    renderPage()
    expect(state.scope.lines).toEqual({ importId: 'imp1' })
  })

  it('scopes matches, candidates, reconciliations and items to the import own account', () => {
    renderPage()
    expect(state.scope.matches).toBe('acc-1')
    expect(state.scope.effects).toBe('acc-1')
    expect(state.scope.reconciliations).toBe('acc-1')
    expect(state.scope.items).toBe('acc-1')
  })
})

describe('StatementImportDetailPage — the model it derives', () => {
  it('tallies open, matched and ignored rows from the real statuses', () => {
    renderPage()
    expect(screen.getByText('reconciliation:detail.showingCount:{"visible":4,"total":4}')).toBeInTheDocument()
  })

  it('filters to the unmatched rows, counting suggested among them', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('tab', { name: 'reconciliation:detail.filter.unmatched' }))
    expect(screen.getByText('reconciliation:detail.showingCount:{"visible":2,"total":4}')).toBeInTheDocument()
  })

  it('searches the row text, not the amount', async () => {
    renderPage()
    await userEvent.type(screen.getByLabelText('reconciliation:detail.search'), 'salary')
    expect(screen.getByText('reconciliation:detail.showingCount:{"visible":1,"total":4}')).toBeInTheDocument()
  })

  it('says when a filter matched nothing, rather than looking empty', async () => {
    renderPage()
    await userEvent.type(screen.getByLabelText('reconciliation:detail.search'), 'no such row')
    expect(screen.getByText('reconciliation:detail.noneMatchFilter')).toBeInTheDocument()
  })
})

describe('StatementImportDetailPage — lifecycle', () => {
  it('does not claim read-only for a staging import', () => {
    renderPage()
    expect(screen.queryByText('reconciliation:detail.completedReadonly')).toBeNull()
  })

  it('marks a committed import read-only and hides the per-line actions', () => {
    state.imp = { ...(state.imp as Record<string, unknown>), status: 'committed' }
    renderPage()
    expect(screen.getAllByText('reconciliation:detail.completedReadonly').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /detail\.ignore/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /detail\.create/ })).toBeNull()
  })

  it('keeps the per-line actions on a reviewed import', () => {
    state.imp = { ...(state.imp as Record<string, unknown>), status: 'reviewed' }
    renderPage()
    expect(screen.getAllByRole('button', { name: /detail\.ignore/ }).length).toBeGreaterThan(0)
  })
})

describe('StatementImportDetailPage — F-9b-2 behaviour is preserved, not fixed', () => {
  it('still offers Restore on an ignored row (existing PostgREST-backed action)', () => {
    renderPage()
    expect(screen.getByRole('button', { name: /detail\.restore/ })).toBeInTheDocument()
  })

  it('still offers Ignore on an open row', () => {
    renderPage()
    expect(screen.getAllByRole('button', { name: /detail\.ignore/ }).length).toBeGreaterThan(0)
  })

  it('shows the stored reason a row was ignored', () => {
    renderPage()
    expect(screen.getByText(/Recorded manually/)).toBeInTheDocument()
  })
})

describe('StatementImportDetailPage — states and disclosures', () => {
  it('shows the not-found surface for an import that does not resolve', () => {
    state.imp = null
    renderPage()
    expect(screen.getByText('reconciliation:detail.notFound')).toBeInTheDocument()
  })

  it('shows an error surface when the import read failed', () => {
    state.importError = true
    renderPage()
    expect(screen.getByText('errors:routeErrorTitle')).toBeInTheDocument()
  })

  it('shows the empty-import surface when the file carried no rows', () => {
    state.lines = []
    renderPage()
    expect(screen.getByText('reconciliation:detail.emptyImport')).toBeInTheDocument()
  })

  it('discloses a capped line read, quoting the rows actually loaded', () => {
    state.linesTruncated = true
    renderPage()
    expect(screen.getByText('reconciliation:bounded.lines:{"count":4}')).toBeInTheDocument()
  })

  it('stops calling the loaded set a total once the read was capped', () => {
    state.linesTruncated = true
    renderPage()
    expect(
      screen.getByText('reconciliation:detail.showingCountTruncated:{"visible":4,"total":4}'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/detail\.showingCount:/)).toBeNull()
  })

  it('discloses capped candidates separately from capped lines', () => {
    state.effectsTruncated = true
    renderPage()
    expect(screen.getByText('reconciliation:bounded.candidates')).toBeInTheDocument()
    expect(screen.queryByText(/bounded\.lines/)).toBeNull()
  })

  it('keeps the way back and offers the real reconcile route', async () => {
    renderPage()
    expect(screen.getByRole('link', { name: 'reconciliation:detail.back' })).toHaveAttribute(
      'href',
      '/app/money/statements',
    )
    await userEvent.click(screen.getByRole('button', { name: /actions\.reconcile/ }))
    expect(navigate).toHaveBeenCalledWith('/app/money/acc-1/reconcile')
  })
})
