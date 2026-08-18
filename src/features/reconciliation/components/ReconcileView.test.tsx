import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ReconcileView } from './ReconcileView'
import type { ReconcileIdentity, ReconcileViewProps } from './ReconcileView'
import { buildLineViews, candidateEligibility } from '../reconcileModel'
import type { ReconcileLineView } from '../reconcileModel'
import type { CandidateView } from '../reconcileModel'
import type { BankStatementLineRow } from '@/lib/supabase/database.types'
import type { ReconciliationResult } from '../domain/reconciliationMath'

/**
 * Premium 1.0 Gate 9b-c-a — the reconciliation surface.
 *
 * The view is pure, so these are behaviour tests on real markup: what a reader
 * can see, what the lifecycle allows, what the surface refuses to claim when a
 * read was capped, and that the engine's own scores and reasons are shown
 * without reinterpretation.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: 'en' },
  }),
}))

const identity = (over: Partial<ReconcileIdentity> = {}): ReconcileIdentity => ({
  accountName: 'Everyday',
  currency: 'RON',
  status: 'draft',
  importLabel: 'march.csv',
  importHref: '/app/money/statements/imp-1',
  periodLabel: '1 Mar 2026 – 31 Mar 2026',
  openingLabel: 'RON 1,000.00',
  closingLabel: 'RON 871.60',
  ...over,
})

const result = (over: Partial<ReconciliationResult> = {}): ReconciliationResult =>
  ({
    reconciledMovements: '-128.4000',
    calculatedClosingBalance: '871.6000',
    difference: '0.0000',
    pendingTotal: '0.0000',
    balanced: true,
    canComplete: true,
    unresolvedLineCount: 0,
    ...over,
  }) as ReconciliationResult

const row = (over: Record<string, unknown> & { id: string }): BankStatementLineRow =>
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
    fingerprint: `fp-${over.id}`,
    status: 'unmatched',
    ignored_reason: null,
    is_archived: false,
    created_at: '2026-03-04T09:00:00Z',
    ...over,
  }) as unknown as BankStatementLineRow

const linesOf = (rows: BankStatementLineRow[], readOnly = false) =>
  buildLineViews({
    lines: rows,
    matchesByLine: new Map(),
    isLiability: false,
    readOnly,
    language: 'en',
  })

const candidate = (over: Partial<CandidateView> = {}): CandidateView => {
  const base = {
    transactionId: 'tx-1',
    label: 'Market run',
    score: 0.87,
    reasons: ['amount_exact', 'date_same'],
    allocatedAmount: '128.40',
    occurredOn: '2026-03-02',
    occurredLabel: '2 Mar 2026',
    currency: 'RON',
    accountId: 'acc-1',
    alreadyReconciled: false,
    ...over,
  }
  // Derived by the production rule unless a test states one explicitly.
  return { eligibility: candidateEligibility(base), ...base } as CandidateView
}

function renderView(over: Partial<ReconcileViewProps> = {}) {
  const handlers = {
    onFilterChange: vi.fn(),
    onSearchChange: vi.fn(),
    onSelectLine: vi.fn(),
    onFinalize: vi.fn(),
    onReopen: vi.fn(),
    onAdjust: vi.fn(),
    onConfirmCandidate: vi.fn(),
    onSplit: vi.fn(),
    onUnconfirm: vi.fn(),
    onIgnore: vi.fn(),
    onRestore: vi.fn(),
    onCreateTransaction: vi.fn(),
  }
  const lines = over.lines ?? linesOf([row({ id: 'l1' })])
  render(
    <MemoryRouter>
      <ReconcileView
        identity={identity()}
        isLoading={false}
        accountMissing={false}
        startSurface={<div data-testid="start-surface" />}
        sectionErrors={{ lines: false, candidates: false, summary: false, imports: false }}
        summary={{ loadedCount: lines.length, tally: { total: lines.length, open: 1, matched: 0, ignored: 0 }, partial: false }}
        result={result()}
        lines={lines}
        visibleLines={over.visibleLines ?? lines}
        filter="all"
        search=""
        selectedLineId={null}
        candidates={[]}
        linesTruncated={false}
        candidatesTruncated={false}
        readOnly={false}
        canReopen={false}
        finalizeLooksReady
        finalizePending={false}
        reopenPending={false}
        pendingLineAction={null}
        finalizeError={null}
        txLabel={(id) => `label:${id}`}
        language="en"
        backHref="/app/money/acc-1"
        {...handlers}
        {...over}
      />
    </MemoryRouter>,
  )
  return handlers
}

const surface = () => document.querySelector('[data-reconcile-surface]')

describe('ReconcileView — states', () => {
  it('keeps the way back visible while loading', () => {
    renderView({ isLoading: true })
    expect(screen.getByRole('link', { name: 'reconciliation:actions.back' })).toBeInTheDocument()
    expect(surface()).toBeNull()
  })

  it('says the account is missing rather than rendering an empty page', () => {
    renderView({ accountMissing: true, identity: null })
    expect(screen.getByText('reconciliation:reconcile.none')).toBeInTheDocument()
  })

  it('shows the start surface when there is no reconciliation yet', () => {
    renderView({ result: null, identity: identity({ status: null, openingLabel: null, closingLabel: null }) })
    expect(screen.getByTestId('start-surface')).toBeInTheDocument()
    expect(screen.queryByText('reconciliation:reconcile.summary')).toBeNull()
  })

  it('shows a create failure on the start surface, where it can be seen', () => {
    renderView({
      result: null,
      identity: identity({ status: null, openingLabel: null, closingLabel: null }),
      finalizeError: 'reconciliation:errors.generic',
    })
    expect(screen.getByText('reconciliation:errors.generic')).toBeInTheDocument()
  })

  it('says there are no rows rather than showing an empty list', () => {
    renderView({ lines: [], visibleLines: [] })
    expect(screen.getByText('reconciliation:reconcile.noLines')).toBeInTheDocument()
  })

  it('distinguishes "no rows at all" from "the filter matched nothing"', () => {
    renderView({ visibleLines: [] })
    expect(screen.getByText('reconciliation:detail.noneMatchFilter')).toBeInTheDocument()
    expect(screen.queryByText('reconciliation:reconcile.noLines')).toBeNull()
  })
})

describe('ReconcileView — a failure in one section leaves the others usable', () => {
  it('keeps the summary when the lines read failed', () => {
    renderView({ sectionErrors: { lines: true, candidates: false, summary: false, imports: false } })
    expect(screen.getByText('reconciliation:reconcile.linesUnavailable')).toBeInTheDocument()
    expect(screen.getByText('reconciliation:reconcile.summary')).toBeInTheDocument()
  })

  it('keeps the lines when the summary failed', () => {
    renderView({ sectionErrors: { lines: false, candidates: false, summary: true, imports: false } })
    expect(screen.getByText('reconciliation:reconcile.summaryUnavailable')).toBeInTheDocument()
    expect(document.querySelectorAll('[data-line-id]').length).toBeGreaterThan(0)
  })

  it('keeps the lines when the candidates failed', () => {
    renderView({ sectionErrors: { lines: false, candidates: true, summary: false, imports: false } })
    expect(screen.getByText('reconciliation:reconcile.candidatesUnavailable')).toBeInTheDocument()
    expect(document.querySelectorAll('[data-line-id]').length).toBeGreaterThan(0)
  })
})

describe('ReconcileView — the lifecycle', () => {
  it.each(['draft', 'reopened', 'completed'])('states %s in words as well as a badge', (status) => {
    renderView({ identity: identity({ status }), readOnly: status === 'completed' })
    expect(screen.getByText(`reconciliation:reconcile.status.${status}`)).toBeInTheDocument()
    expect(screen.getByText(`reconciliation:reconcile.statusExplain.${status}`)).toBeInTheDocument()
  })

  it('announces a completed reconciliation as read-only and hides finalize', () => {
    renderView({ identity: identity({ status: 'completed' }), readOnly: true })
    expect(screen.getByText('reconciliation:reconcile.completedReadonly')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /reconcile\.finalize/ })).toBeNull()
  })

  it('offers reopen only when the contract allows it', () => {
    renderView({ identity: identity({ status: 'completed' }), readOnly: true, canReopen: true })
    expect(screen.getByRole('button', { name: /reconcile\.reopen/ })).toBeInTheDocument()
  })

  it('drops every row action once read-only', () => {
    renderView({
      identity: identity({ status: 'completed' }),
      readOnly: true,
      lines: linesOf([row({ id: 'l1' })], true),
      visibleLines: linesOf([row({ id: 'l1' })], true),
    })
    expect(screen.queryByRole('button', { name: /detail\.ignore/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /detail\.split/ })).toBeNull()
  })

  it('publishes the lifecycle and read-only flag as data', () => {
    renderView({ identity: identity({ status: 'completed' }), readOnly: true })
    expect(surface()?.getAttribute('data-reconcile-status')).toBe('completed')
    expect(surface()?.getAttribute('data-reconcile-readonly')).toBe('true')
  })
})

describe('ReconcileView — the summary shows only engine figures', () => {
  it('renders the engine result, formatted in the account currency', () => {
    renderView()
    const section = screen.getByRole('region', { name: 'reconciliation:reconcile.summary' })
    // Opening once; the closing figure appears twice — as the statement's own
    // closing balance and as the engine's calculated one, which is exactly the
    // comparison the reader is being shown.
    expect(within(section).getByText('RON 1,000.00')).toBeInTheDocument()
    expect(within(section).getAllByText('RON 871.60')).toHaveLength(2)
  })

  it('says balanced when the engine says balanced', () => {
    renderView()
    expect(screen.getByText('reconciliation:reconcile.balanced')).toBeInTheDocument()
  })

  it('says not balanced when it is not', () => {
    renderView({ result: result({ balanced: false, canComplete: false, difference: '12.0000' }) })
    expect(screen.getByText('reconciliation:reconcile.notBalanced')).toBeInTheDocument()
  })

  it('states that the server remains the authority on finalizing', () => {
    renderView()
    expect(screen.getByText('reconciliation:reconcile.serverAuthority')).toBeInTheDocument()
  })

  it('disables finalize when the engine says it is not ready', () => {
    renderView({ finalizeLooksReady: false })
    expect(screen.getByRole('button', { name: /reconcile\.finalize/ })).toBeDisabled()
  })
})

describe('ReconcileView — truncation is disclosed, never absorbed', () => {
  it('says nothing extra when every read was complete', () => {
    renderView()
    expect(screen.queryByText(/bounded\.summary/)).toBeNull()
    expect(screen.queryByText(/bounded\.lines/)).toBeNull()
  })

  it('warns that the summary may be partial when a read was capped', () => {
    renderView({
      summary: { loadedCount: 500, tally: { total: 500, open: 1, matched: 0, ignored: 0 }, partial: true },
    })
    expect(screen.getByText('reconciliation:bounded.summary')).toBeInTheDocument()
  })

  it('quotes the rows LOADED in the line notice, never a cap', () => {
    renderView({
      linesTruncated: true,
      summary: { loadedCount: 500, tally: { total: 500, open: 1, matched: 0, ignored: 0 }, partial: true },
    })
    expect(screen.getByText('reconciliation:bounded.lines:{"count":500}')).toBeInTheDocument()
  })

  it('stops calling the loaded set a total once the read was capped', () => {
    renderView({
      linesTruncated: true,
      visibleLines: linesOf([row({ id: 'l1' })]),
      summary: { loadedCount: 500, tally: { total: 500, open: 1, matched: 0, ignored: 0 }, partial: true },
    })
    expect(
      screen.getByText('reconciliation:reconcile.showingCountTruncated:{"visible":1,"total":500}'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/reconcile\.showingCount:/)).toBeNull()
  })

  it('does NOT disable finalize over a capped local read', () => {
    renderView({ linesTruncated: true })
    expect(screen.getByRole('button', { name: /reconcile\.finalize/ })).toBeEnabled()
  })

  it('marks capped candidates separately from capped lines', () => {
    renderView({ candidatesTruncated: true })
    expect(surface()?.getAttribute('data-candidates-truncated')).toBe('true')
    expect(surface()?.getAttribute('data-lines-truncated')).toBe('false')
  })
})

describe('ReconcileView — the line list', () => {
  it('shows the date, the description, the direction and the amount together', () => {
    renderView()
    const item = document.querySelector('[data-line-id="l1"]') as HTMLElement
    expect(within(item).getByText('Grocery store')).toBeInTheDocument()
    expect(item.querySelector('[data-financial-field="amount"]')?.textContent).toContain('128.40')
    expect(item.querySelector('[data-financial-field="date"]')).not.toBeNull()
    expect(item.querySelector('[data-financial-field="direction"]')).not.toBeNull()
  })

  it('keeps the amount from shrinking, so the description truncates instead', () => {
    renderView()
    const amount = document.querySelector('[data-financial-field="amount"]')
    expect(amount?.className).toContain('shrink-0')
    expect(amount?.className).toContain('whitespace-nowrap')
  })

  it('never prints a raw ISO date', () => {
    renderView()
    expect(document.body.textContent ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })

  it('shows the stored reason an ignored row was ignored', () => {
    const rows = linesOf([row({ id: 'l1', status: 'ignored', ignored_reason: 'Recorded manually' })])
    renderView({ lines: rows, visibleLines: rows })
    expect(screen.getByText(/Recorded manually/)).toBeInTheDocument()
  })

  it('reports a selection instead of owning it', async () => {
    const handlers = renderView()
    await userEvent.click(screen.getByRole('button', { expanded: false }))
    expect(handlers.onSelectLine).toHaveBeenCalledWith('l1')
  })

  it('offers the four real filters, with exactly one selected', () => {
    renderView()
    expect(screen.getAllByRole('tab')).toHaveLength(4)
    expect(screen.getAllByRole('tab').filter((tab) => tab.getAttribute('aria-selected') === 'true')).toHaveLength(1)
  })

  it('nests no interactive control inside another', () => {
    renderView()
    const nested = [...document.querySelectorAll<HTMLElement>('button, a[href], input')].filter(
      (element) => element.querySelector('button, a[href], input') !== null,
    )
    expect(nested).toEqual([])
  })
})

describe('ReconcileView — the candidate inspector', () => {
  const withCandidates = (over: Partial<ReconcileViewProps> = {}) =>
    renderView({ selectedLineId: 'l1', candidates: [candidate()], ...over })

  it('asks the reader to choose a row before showing anything', () => {
    renderView()
    expect(screen.getByText('reconciliation:reconcile.selectLine')).toBeInTheDocument()
  })

  it('shows the engine reasons verbatim, without reinterpretation', () => {
    withCandidates()
    expect(screen.getByText('reconciliation:detail.reason.amount_exact')).toBeInTheDocument()
    expect(screen.getByText('reconciliation:detail.reason.date_same')).toBeInTheDocument()
  })

  it('keeps the engine order rather than re-sorting by score', () => {
    withCandidates({
      candidates: [
        candidate({ transactionId: 'tx-low', label: 'Low', score: 0.2 }),
        candidate({ transactionId: 'tx-high', label: 'High', score: 0.99 }),
      ],
    })
    const ids = [...document.querySelectorAll('[data-candidate-id]')].map((element) =>
      element.getAttribute('data-candidate-id'),
    )
    expect(ids).toEqual(['tx-low', 'tx-high'])
  })

  it('shows the currency, so a cross-currency candidate can never look eligible', () => {
    withCandidates({ candidates: [candidate({ currency: 'EUR' })] })
    const item = document.querySelector('[data-candidate-id]') as HTMLElement
    expect(within(item).getByText('EUR')).toBeInTheDocument()
  })

  it('marks an already-reconciled candidate rather than hiding it', () => {
    withCandidates({ candidates: [candidate({ alreadyReconciled: true })] })
    // Gate 9b-c-a.1 — the reason is now stated in full, and it explains what to
    // do instead, rather than repeating the engine's one-word chip.
    expect(
      screen.getByText('reconciliation:reconcile.candidateAlreadyReconciled'),
    ).toBeInTheDocument()
  })

  it('says there are no suggestions rather than showing an empty box', () => {
    withCandidates({ candidates: [] })
    expect(screen.getByText('reconciliation:detail.noSuggestions')).toBeInTheDocument()
  })

  it('confirms through the callback, carrying the engine candidate unchanged', async () => {
    const handlers = withCandidates()
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:detail.confirm' }))
    expect(handlers.onConfirmCandidate).toHaveBeenCalledWith('l1', expect.objectContaining({
      transactionId: 'tx-1',
      score: 0.87,
      allocatedAmount: '128.40',
    }))
  })

  it('discloses a capped candidate read inside the inspector', () => {
    withCandidates({ candidatesTruncated: true })
    expect(screen.getByText('reconciliation:bounded.candidates')).toBeInTheDocument()
  })
})

describe('ReconcileView — mutations lock only their own controls', () => {
  it('publishes the in-flight mutation as data', () => {
    renderView({ finalizePending: true })
    expect(surface()?.getAttribute('data-mutation-state')).toBe('finalize-pending')
  })

  it('reports an error state once a mutation failed', () => {
    renderView({ finalizeError: 'reconciliation:errors.generic' })
    expect(surface()?.getAttribute('data-mutation-state')).toBe('error')
    expect(screen.getByRole('alert')).toHaveTextContent('reconciliation:errors.generic')
  })

  it('locks the row whose action is in flight', () => {
    renderView({ pendingLineAction: { lineId: 'l1', action: 'ignore' } })
    expect(screen.getByRole('button', { name: /detail\.ignore/ })).toBeDisabled()
  })

  it('leaves other rows usable while one is busy', () => {
    const rows = linesOf([row({ id: 'l1' }), row({ id: 'l2', description: 'Salary' })])
    renderView({ lines: rows, visibleLines: rows, pendingLineAction: { lineId: 'l1', action: 'ignore' } })
    const other = document.querySelector('[data-line-id="l2"]') as HTMLElement
    expect(within(other).getByRole('button', { name: /detail\.ignore/ })).toBeEnabled()
  })
})

describe('ReconcileView — structure', () => {
  it('has exactly one h1', () => {
    renderView()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('never skips a heading level', () => {
    renderView()
    const levels = [...document.querySelectorAll('h1, h2, h3, h4')].map((heading) =>
      Number(heading.tagName.slice(1)),
    )
    for (let index = 1; index < levels.length; index += 1) {
      expect((levels[index] ?? 1) - (levels[index - 1] ?? 1)).toBeLessThanOrEqual(1)
    }
  })

  it('names its regions', () => {
    renderView()
    expect(screen.getByRole('region', { name: 'reconciliation:reconcile.summary' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'reconciliation:reconcile.lines' })).toBeInTheDocument()
  })

  it('links back to the account it came from', () => {
    renderView()
    expect(screen.getByRole('link', { name: 'reconciliation:actions.back' })).toHaveAttribute(
      'href',
      '/app/money/acc-1',
    )
  })
})

/**
 * Gate 9b-c-a.1, Finding A — an ineligible candidate must not present a primary
 * action that looks available.
 *
 * `buildCandidates` marks a transaction `already_reconciled` once it holds a
 * CONFIRMED match on this account, and `confirm_statement_match` caps the total
 * at `abs(effect)` — so one-click confirm on such a transaction is normally
 * REFUSED by the database. V1 rendered the same enabled blue button for it as
 * for an eligible candidate, which turned that refusal into an ordinary click.
 */
describe('ReconcileView — candidate eligibility', () => {
  const withCandidates = (candidates: CandidateView[], over: Partial<ReconcileViewProps> = {}) =>
    renderView({ selectedLineId: 'l1', candidates, ...over })

  const itemFor = (transactionId: string) =>
    document.querySelector(`[data-candidate-id="${transactionId}"]`) as HTMLElement

  it('an eligible candidate keeps the real confirm action, enabled', () => {
    withCandidates([candidate()])
    const button = within(itemFor('tx-1')).getByRole('button', {
      name: 'reconciliation:detail.confirm',
    })
    expect(button).toBeEnabled()
  })

  it('an already-reconciled candidate has NO confirm action', () => {
    withCandidates([candidate({ transactionId: 'tx-done', alreadyReconciled: true })])
    expect(
      within(itemFor('tx-done')).queryByRole('button', { name: 'reconciliation:detail.confirm' }),
    ).toBeNull()
  })

  it('it offers a clearly DISABLED control instead', () => {
    withCandidates([candidate({ transactionId: 'tx-done', alreadyReconciled: true })])
    const button = within(itemFor('tx-done')).getByRole('button', {
      name: 'reconciliation:reconcile.candidateUnavailable',
    })
    expect(button).toBeDisabled()
  })

  it('the handler cannot be called for it, even by clicking', async () => {
    const handlers = withCandidates([
      candidate({ transactionId: 'tx-done', alreadyReconciled: true }),
    ])
    const button = within(itemFor('tx-done')).getByRole('button', {
      name: 'reconciliation:reconcile.candidateUnavailable',
    })
    await userEvent.click(button, { pointerEventsCheck: 0 })
    expect(handlers.onConfirmCandidate).not.toHaveBeenCalled()
  })

  it('states the reason in words, not only in colour', () => {
    withCandidates([candidate({ transactionId: 'tx-done', alreadyReconciled: true })])
    expect(
      within(itemFor('tx-done')).getByText('reconciliation:reconcile.candidateAlreadyReconciled'),
    ).toBeInTheDocument()
  })

  it('associates that reason with the control for a screen reader', () => {
    withCandidates([candidate({ transactionId: 'tx-done', alreadyReconciled: true })])
    const button = within(itemFor('tx-done')).getByRole('button', {
      name: 'reconciliation:reconcile.candidateUnavailable',
    })
    const describedBy = button.getAttribute('aria-describedby')
    expect(describedBy).toBe('candidate-reason-tx-done')
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      'reconciliation:reconcile.candidateAlreadyReconciled',
    )
  })

  it('distinguishes the two visually WITHOUT relying on colour', () => {
    withCandidates([
      candidate({ transactionId: 'tx-ok' }),
      candidate({ transactionId: 'tx-done', alreadyReconciled: true }),
    ])
    // A dashed border is a non-colour cue; the disabled state and the reason
    // text carry the rest.
    expect(itemFor('tx-done').className).toContain('border-dashed')
    expect(itemFor('tx-ok').className).not.toContain('border-dashed')
  })

  it('publishes the eligibility as data for the preview audit', () => {
    withCandidates([
      candidate({ transactionId: 'tx-ok' }),
      candidate({ transactionId: 'tx-done', alreadyReconciled: true }),
    ])
    expect(itemFor('tx-ok').getAttribute('data-candidate-eligibility')).toBe('eligible')
    expect(itemFor('tx-done').getAttribute('data-candidate-eligibility')).toBe('already-reconciled')
  })

  it('keeps showing it — with its score and reasons — rather than hiding it', () => {
    withCandidates([candidate({ transactionId: 'tx-done', alreadyReconciled: true })])
    expect(itemFor('tx-done')).toBeInTheDocument()
    expect(within(itemFor('tx-done')).getByText('reconciliation:detail.reason.amount_exact')).toBeInTheDocument()
  })

  it('does not regress the line own confirmed match', () => {
    // The row still lists what it is matched to, and still offers unconfirm.
    const rows = linesOf([row({ id: 'l1', status: 'matched' })])
    const withMatch = rows.map((view) => ({
      ...view,
      confirmedMatches: [
        { id: 'm1', transaction_id: 'tx-1', allocated_amount: '128.40', status: 'confirmed' },
      ] as unknown as ReconcileLineView['confirmedMatches'],
    }))
    renderView({ lines: withMatch, visibleLines: withMatch })
    expect(screen.getByText(/reconciliation:detail.matchedTo/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'reconciliation:detail.unconfirm' }),
    ).toBeInTheDocument()
  })
})
