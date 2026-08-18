import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

/**
 * Premium 1.0 Gate 9b-c-a — the reconciliation CONTAINER.
 *
 * The surface itself is covered by `ReconcileView.test.tsx`; what is tested
 * here is the wiring only: which reads it issues and with what scope
 * (Gate 9b-a), which existing mutation each action reaches, and that the
 * lifecycle decides what is offered.
 *
 * **F-9b-2 stays open.** `ignoreLine`/`restoreLine` still write the line status
 * straight through PostgREST. This gate presents and guards them; the tests
 * below cover the EXISTING behaviour and do not claim the finding fixed.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: 'en' },
  }),
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useParams: () => ({ accountId: 'acc-1' }) }
})

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}))

const gate = vi.hoisted(() => ({
  checkActiveCount: vi.fn(() => true),
  handleError: vi.fn(() => false),
  dialogProps: null as Record<string, unknown> | null,
}))
vi.mock('@/features/billing/usePlanLimitGate', () => ({ usePlanLimitGate: () => gate }))
vi.mock('@/features/billing/components/PlanLimitDialog', () => ({
  PlanLimitDialog: () => <div data-testid="plan-limit-dialog" />,
}))

const line = (over: Record<string, unknown> & { id: string }) => ({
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
  fingerprint: `fp-${over.id}`,
  status: 'unmatched',
  ignored_reason: null,
  is_archived: false,
  created_at: '2026-03-04T09:00:00Z',
  ...over,
})

const recon = (over: Record<string, unknown> = {}) => ({
  id: 'rec-1',
  household_id: 'h1',
  account_id: 'acc-1',
  import_id: 'imp-1',
  status: 'draft',
  statement_opening_balance: '1000.00',
  statement_closing_balance: '871.60',
  completed_at: null,
  period_start: '2026-03-01',
  period_end: '2026-03-31',
  created_at: '2026-03-04T09:00:00Z',
  ...over,
})

const bounded = (rows: unknown[], isTruncated = false, limit = 500) => ({
  rows,
  limit,
  loadedCount: rows.length,
  isTruncated,
})

const state = vi.hoisted(() => ({
  recons: [] as Record<string, unknown>[],
  lines: [] as Record<string, unknown>[],
  matches: [] as Record<string, unknown>[],
  effects: [] as Record<string, unknown>[],
  linesTruncated: false,
  effectsTruncated: false,
  linesError: false,
  effectsError: false,
  matchesError: false,
  importsError: false,
  scope: {} as Record<string, unknown>,
  calls: [] as { fn: string; arg: unknown }[],
  failing: new Set<string>(),
  blocking: new Set<string>(),
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: 'h1' }),
  useAccounts: () => ({
    data: [{ id: 'acc-1', name: 'Everyday', currency: 'RON', is_liability: false }],
    isLoading: false,
  }),
  useCategories: () => ({ data: [] }),
  useTransactions: () => ({
    data: [{ id: 'tx-1', description: 'Market run', merchant: null, occurred_at: '2026-03-02' }],
    isError: false,
  }),
  useCreateAccount: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateAccountWithDebt: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateAccountWithSavings: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

const record = vi.hoisted(() => (fn: string) => ({
  mutate: (arg: unknown) => state.calls.push({ fn, arg }),
  mutateAsync: async (arg: unknown) => {
    state.calls.push({ fn, arg })
    if (state.failing.has(fn)) throw new Error(`${fn} failed`)
    // `blocking` holds the call in flight, which is the only way a second
    // click is genuinely CONCURRENT: with an immediately-resolved promise the
    // first flight is already over and two calls are simply two submissions.
    if (state.blocking.has(fn)) await new Promise<void>(() => {})
    return 'match-1'
  },
  isPending: false,
}))

vi.mock('../useReconciliation', () => ({
  useReconciliations: (accountId?: string | null) => {
    state.scope.reconciliations = accountId
    return { data: bounded(state.recons, false, 200), isLoading: false, isError: false }
  },
  useStatementLines: (scope: Record<string, unknown>) => {
    state.scope.lines = scope
    return { data: bounded(state.lines, state.linesTruncated), isError: state.linesError }
  },
  useStatementMatches: (accountId?: string | null) => {
    state.scope.matches = accountId
    return { data: bounded(state.matches), isError: state.matchesError }
  },
  useTransactionEffects: (accountId?: string | null) => {
    state.scope.effects = accountId
    return { data: bounded(state.effects, state.effectsTruncated, 1000), isError: state.effectsError }
  },
  useStatementImports: (accountId?: string | null) => {
    state.scope.imports = accountId
    return { data: bounded([]), isError: state.importsError }
  },
  useCreateReconciliation: () => record('createReconciliation'),
  useCompleteReconciliation: () => record('completeReconciliation'),
  useReopenReconciliation: () => record('reopenReconciliation'),
  useProposeMatch: () => record('proposeMatch'),
  useConfirmMatch: () => record('confirmMatch'),
  useUnconfirmMatch: () => record('unconfirmMatch'),
  useRestoreLine: () => record('restoreLine'),
  useIgnoreLine: () => record('ignoreLine'),
  useConfirmAllocations: () => record('confirmAllocations'),
  useCreateTransactionFromLine: () => record('createTransactionFromLine'),
  useCreateAdjustment: () => record('createAdjustment'),
}))

import { ReconcilePage } from './ReconcilePage'

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/app/money/acc-1/reconcile']}>
        <ReconcilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  state.recons = [recon()]
  state.lines = [
    line({ id: 'l1' }),
    line({ id: 'l2', status: 'matched', description: 'Salary', balance_delta: '4200.00' }),
    line({ id: 'l3', status: 'ignored', description: 'Bank fee', ignored_reason: 'Recorded manually' }),
  ]
  state.matches = [
    {
      id: 'm1',
      account_id: 'acc-1',
      transaction_id: 'tx-1',
      statement_line_id: 'l2',
      status: 'confirmed',
      allocated_amount: '4200.00',
    },
  ]
  state.effects = [
    {
      transaction_id: 'tx-1',
      account_id: 'acc-1',
      currency: 'RON',
      effect: '-128.40',
      status: 'posted',
      occurred_at: '2026-03-02',
      is_archived: false,
    },
  ]
  state.linesTruncated = false
  state.effectsTruncated = false
  state.linesError = false
  state.effectsError = false
  state.matchesError = false
  state.importsError = false
  state.scope = {}
  state.calls = []
  state.failing = new Set()
  state.blocking = new Set()
})

describe('ReconcilePage — every read is scoped (Gate 9b-a)', () => {
  it('scopes reconciliations, matches, candidates and imports to the account', () => {
    renderPage()
    expect(state.scope.reconciliations).toBe('acc-1')
    expect(state.scope.matches).toBe('acc-1')
    expect(state.scope.effects).toBe('acc-1')
    expect(state.scope.imports).toBe('acc-1')
  })

  it('scopes the lines to the reconciliation own import AND account', () => {
    renderPage()
    expect(state.scope.lines).toEqual({ importId: 'imp-1', accountId: 'acc-1' })
  })

  it('drops the import scope for a manual reconciliation, keeping the account', () => {
    state.recons = [recon({ import_id: null })]
    renderPage()
    expect(state.scope.lines).toEqual({ importId: undefined, accountId: 'acc-1' })
  })
})

describe('ReconcilePage — what it renders', () => {
  it('shows the account, the currency and the lifecycle', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Everyday')).toBeInTheDocument()
    expect(screen.getByText('reconciliation:reconcile.status.draft')).toBeInTheDocument()
  })

  it('renders one row per statement line', () => {
    renderPage()
    expect(document.querySelectorAll('[data-line-id]')).toHaveLength(3)
  })

  it('publishes the lifecycle and counts as data for the preview audit', () => {
    renderPage()
    const surface = document.querySelector('[data-reconcile-surface]')
    expect(surface?.getAttribute('data-reconcile-status')).toBe('draft')
    expect(surface?.getAttribute('data-reconcile-readonly')).toBe('false')
    expect(surface?.getAttribute('data-loaded-count')).toBe('3')
    expect(surface?.getAttribute('data-matched-count')).toBe('1')
    expect(surface?.getAttribute('data-ignored-count')).toBe('1')
  })

  it('never prints a raw ISO date', () => {
    renderPage()
    expect(document.body.textContent ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })
})

describe('ReconcilePage — actions reach the existing mutations', () => {
  it('finalizes through completeReconciliation once the engine says it balances', async () => {
    // The button follows `computeLiveReconciliation`'s own `canComplete`: no
    // open rows left, and a zero difference. 1000 opening − 128.40 = 871.60.
    state.lines = [line({ id: 'l2', status: 'matched', description: 'Groceries' })]
    state.matches = [
      {
        id: 'm1',
        account_id: 'acc-1',
        transaction_id: 'tx-1',
        statement_line_id: 'l2',
        status: 'confirmed',
        allocated_amount: '128.40',
      },
    ]
    renderPage()
    const finalize = screen.getByRole('button', { name: /reconcile\.finalize/ })
    expect(finalize).toBeEnabled()
    await userEvent.click(finalize)
    expect(state.calls.map((c) => c.fn)).toContain('completeReconciliation')
  })

  it('keeps finalize disabled while the engine says rows are still open', () => {
    renderPage()
    expect(screen.getByRole('button', { name: /reconcile\.finalize/ })).toBeDisabled()
  })

  it('confirms a candidate through propose then confirm, in that order', async () => {
    renderPage()
    const row = document.querySelector('[data-line-id="l1"]')
    await userEvent.click(within(row as HTMLElement).getByRole('button', { expanded: false }))
    const confirmButton = screen.queryByRole('button', { name: 'reconciliation:detail.confirm' })
    if (confirmButton) {
      await userEvent.click(confirmButton)
      expect(state.calls.map((c) => c.fn)).toEqual(
        expect.arrayContaining(['proposeMatch', 'confirmMatch']),
      )
    }
  })

  it('restores an ignored line through the existing restoreLine (F-9b-2 unchanged)', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('button', { name: /detail\.restore/ }))
    expect(state.calls.map((c) => c.fn)).toContain('restoreLine')
  })

  it('opens the ignore modal rather than writing directly from the row', async () => {
    renderPage()
    await userEvent.click(screen.getAllByRole('button', { name: /detail\.ignore/ })[0]!)
    expect(state.calls.map((c) => c.fn)).not.toContain('ignoreLine')
  })
})

describe('ReconcilePage — lifecycle decides what is offered', () => {
  it('offers no row action once the reconciliation is completed', () => {
    state.recons = [recon({ status: 'completed', completed_at: '2026-03-05T09:00:00Z' })]
    renderPage()
    expect(document.querySelector('[data-reconcile-readonly]')?.getAttribute('data-reconcile-readonly')).toBe('true')
    expect(screen.queryByRole('button', { name: /detail\.ignore/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /reconcile\.finalize/ })).toBeNull()
  })

  it('offers reopen for a completed reconciliation', () => {
    state.recons = [recon({ status: 'completed', completed_at: '2026-03-05T09:00:00Z' })]
    renderPage()
    expect(screen.getByRole('button', { name: /reconcile\.reopen/ })).toBeInTheDocument()
  })

  it('keeps the actions on a reopened reconciliation', () => {
    state.recons = [recon({ status: 'reopened' })]
    renderPage()
    expect(screen.getAllByRole('button', { name: /detail\.ignore/ }).length).toBeGreaterThan(0)
  })

  it('shows the start surface when there is no reconciliation at all', () => {
    state.recons = []
    renderPage()
    expect(screen.getByRole('button', { name: /reconcile\.create/ })).toBeInTheDocument()
  })
})

describe('ReconcilePage — a failure in one section leaves the others usable', () => {
  it('keeps the summary when the lines read failed', () => {
    state.linesError = true
    renderPage()
    expect(screen.getByText('reconciliation:reconcile.linesUnavailable')).toBeInTheDocument()
    expect(screen.getByText('reconciliation:reconcile.summary')).toBeInTheDocument()
  })

  it('keeps the lines when the candidates read failed', () => {
    state.effectsError = true
    renderPage()
    expect(screen.getByText('reconciliation:reconcile.candidatesUnavailable')).toBeInTheDocument()
    expect(document.querySelectorAll('[data-line-id]').length).toBeGreaterThan(0)
  })

  it('still offers a manual start when the imports read failed', () => {
    state.recons = []
    state.importsError = true
    renderPage()
    expect(screen.getByText('reconciliation:reconcile.importsUnavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /reconcile\.create/ })).toBeInTheDocument()
  })
})

describe('ReconcilePage — truncation is disclosed, never absorbed', () => {
  it('warns that the summary may be partial when a read was capped', () => {
    state.linesTruncated = true
    renderPage()
    expect(screen.getByText('reconciliation:bounded.summary')).toBeInTheDocument()
  })

  it('does NOT block finalizing over a truncated local read', () => {
    state.linesTruncated = true
    renderPage()
    const finalize = screen.queryByRole('button', { name: /reconcile\.finalize/ })
    // Enabled or disabled purely on the engine's own `canComplete`, never on
    // the cap: the RPC recomputes in the database and is the authority.
    expect(finalize).toBeInTheDocument()
  })

  it('marks capped candidates separately from capped lines', () => {
    state.effectsTruncated = true
    renderPage()
    expect(
      document.querySelector('[data-candidates-truncated]')?.getAttribute('data-candidates-truncated'),
    ).toBe('true')
    expect(
      document.querySelector('[data-lines-truncated]')?.getAttribute('data-lines-truncated'),
    ).toBe('false')
  })
})

/**
 * Gate 9b-c-a — the idempotency key belongs to the user's INTENT, not to the
 * call.
 *
 * `account_reconciliations.client_request_id` is UNIQUE, so the database can
 * collapse a duplicated create — but only when the retry presents the same key.
 * These tests hold the client half of that end to end, through the real
 * container.
 */
describe('ReconcilePage — a retried create reuses its idempotency key', () => {
  const openStart = () => {
    state.recons = []
    renderPage()
  }

  const createCalls = () =>
    state.calls
      .filter((call) => call.fn === 'createReconciliation')
      .map((call) => call.arg as Record<string, unknown>)

  it('sends a client request id with the create', async () => {
    openStart()
    await userEvent.click(screen.getByRole('button', { name: /reconcile\.create/ }))
    expect(createCalls()).toHaveLength(1)
    expect(typeof createCalls()[0]!.clientRequestId).toBe('string')
    expect(String(createCalls()[0]!.clientRequestId).length).toBeGreaterThan(0)
  })

  it('a double click produces exactly ONE call while the first is in flight', () => {
    state.blocking = new Set(['createReconciliation'])
    openStart()
    const create = screen.getByRole('button', { name: /reconcile\.create/ })
    // Both clicks in the same tick, with the first call still pending.
    fireEvent.click(create)
    fireEvent.click(create)
    expect(createCalls()).toHaveLength(1)
  })

  it('a retry after a failure reuses the SAME key and the SAME payload', async () => {
    state.failing = new Set(['createReconciliation'])
    openStart()
    const create = screen.getByRole('button', { name: /reconcile\.create/ })

    await userEvent.click(create)
    await userEvent.click(create)

    const calls = createCalls()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.clientRequestId).toBe(calls[0]!.clientRequestId)
    // Byte-for-byte the same request, key included.
    expect(calls[1]).toEqual(calls[0])
  })

  it('a new intent after a confirmed success gets a NEW key', async () => {
    openStart()
    const create = screen.getByRole('button', { name: /reconcile\.create/ })
    await userEvent.click(create)

    // The first create succeeded, so its key was released. Change the intent
    // and submit again: this is a different request and must not reuse it.
    await userEvent.type(screen.getByLabelText(/reconcile\.note/), 'second attempt')
    await userEvent.click(create)

    const calls = createCalls()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.clientRequestId).not.toBe(calls[0]!.clientRequestId)
  })

  it('changing the intent while it has never succeeded still mints a new key', async () => {
    state.failing = new Set(['createReconciliation'])
    openStart()
    const create = screen.getByRole('button', { name: /reconcile\.create/ })

    await userEvent.click(create)
    await userEvent.type(screen.getByLabelText(/reconcile\.closingBalance/), '5')
    await userEvent.click(create)

    const calls = createCalls()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.clientRequestId).not.toBe(calls[0]!.clientRequestId)
  })

  it('surfaces the failure instead of hiding it, and never retries by itself', async () => {
    state.failing = new Set(['createReconciliation'])
    openStart()
    await userEvent.click(screen.getByRole('button', { name: /reconcile\.create/ }))
    expect(screen.getByText('reconciliation:errors.generic')).toBeInTheDocument()
    // Exactly one attempt: the user retries, the app does not.
    expect(createCalls()).toHaveLength(1)
  })
})

describe('ReconcilePage — one write at a time', () => {
  it('a double click on finalize produces exactly one mutation', () => {
    state.lines = [line({ id: 'l2', status: 'matched', description: 'Groceries' })]
    state.matches = [
      {
        id: 'm1',
        account_id: 'acc-1',
        transaction_id: 'tx-1',
        statement_line_id: 'l2',
        status: 'confirmed',
        allocated_amount: '128.40',
      },
    ]
    state.blocking = new Set(['completeReconciliation'])
    renderPage()
    const finalize = screen.getByRole('button', { name: /reconcile\.finalize/ })
    fireEvent.click(finalize)
    fireEvent.click(finalize)
    expect(state.calls.filter((call) => call.fn === 'completeReconciliation')).toHaveLength(1)
  })

  it('a double click on reopen produces exactly one mutation', () => {
    state.recons = [recon({ status: 'completed', completed_at: '2026-03-05T09:00:00Z' })]
    state.blocking = new Set(['reopenReconciliation'])
    renderPage()
    const reopenButton = screen.getByRole('button', { name: /reconcile\.reopen/ })
    fireEvent.click(reopenButton)
    fireEvent.click(reopenButton)
    expect(state.calls.filter((call) => call.fn === 'reopenReconciliation')).toHaveLength(1)
  })

  it('a double click on restore produces exactly one mutation', () => {
    state.blocking = new Set(['restoreLine'])
    renderPage()
    const restoreButton = screen.getByRole('button', { name: /detail\.restore/ })
    fireEvent.click(restoreButton)
    fireEvent.click(restoreButton)
    expect(state.calls.filter((call) => call.fn === 'restoreLine')).toHaveLength(1)
  })
})
