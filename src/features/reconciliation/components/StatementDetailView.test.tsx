import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { StatementDetailView } from './StatementDetailView'
import type { StatementIdentity } from './StatementDetailView'

/**
 * Premium 1.0 Gate 9b-b — the statement detail surface.
 *
 * The lifecycle is the spine of this page: `committed` and `archived` are
 * read-only, and the page must SAY so rather than let a user discover it from
 * a rejected write. The other half is scope honesty — a capped line read and a
 * capped candidate read are two different admissions, made separately.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: 'en' },
  }),
}))

const identity = (over: Partial<StatementIdentity> = {}): StatementIdentity => ({
  accountName: 'Everyday',
  currency: 'RON',
  format: 'CSV',
  fileName: 'march.csv',
  status: 'staging',
  importedLabel: '4 Mar 2026',
  periodLabel: '1 Mar 2026 – 31 Mar 2026',
  openingBalance: '8200.0000',
  closingBalance: '8420.5000',
  ...over,
})

function renderView(over: Partial<Parameters<typeof StatementDetailView>[0]> = {}) {
  const onFilterChange = vi.fn()
  const onSearchChange = vi.fn()
  const onReconcile = vi.fn()
  render(
    <MemoryRouter>
      <StatementDetailView
        identity={identity()}
        loadedCount={6}
        isLoading={false}
        isError={false}
        notFound={false}
        tally={{ total: 6, open: 2, matched: 3, ignored: 1 }}
        visibleCount={6}
        filter="all"
        onFilterChange={onFilterChange}
        search=""
        onSearchChange={onSearchChange}
        linesTruncated={false}
        candidatesTruncated={false}
        reconcileHref="/app/money/acc-1/reconcile"
        onReconcile={onReconcile}
        language="en"
        {...over}
      >
        <li data-testid="line">a line</li>
      </StatementDetailView>
    </MemoryRouter>,
  )
  return { onFilterChange, onSearchChange, onReconcile }
}

describe('StatementDetailView — states', () => {
  it('keeps the way back visible while loading', () => {
    renderView({ isLoading: true })
    expect(screen.getByRole('link', { name: 'reconciliation:detail.back' })).toBeInTheDocument()
    expect(screen.queryByTestId('line')).toBeNull()
  })

  it('reports a failed read as an error, not as an empty statement', () => {
    renderView({ isError: true })
    expect(screen.getByText('errors:routeErrorTitle')).toBeInTheDocument()
    expect(screen.queryByText('reconciliation:detail.emptyImport')).toBeNull()
  })

  it('says a missing statement is missing, and offers the way back', () => {
    renderView({ notFound: true, identity: null })
    expect(screen.getByText('reconciliation:detail.notFound')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'reconciliation:detail.back' }).length).toBeGreaterThan(0)
  })

  it('distinguishes an empty import from a filter that matched nothing', () => {
    renderView({ tally: { total: 0, open: 0, matched: 0, ignored: 0 }, visibleCount: 0 })
    expect(screen.getByText('reconciliation:detail.emptyImport')).toBeInTheDocument()

    renderView({ visibleCount: 0 })
    expect(screen.getByText('reconciliation:detail.noneMatchFilter')).toBeInTheDocument()
  })
})

describe('StatementDetailView — identity and lifecycle', () => {
  it('leads with the account and shows format, currency and date', () => {
    renderView()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Everyday')
    expect(screen.getByText('CSV')).toBeInTheDocument()
    expect(screen.getByText('RON')).toBeInTheDocument()
    expect(screen.getByText('4 Mar 2026')).toBeInTheDocument()
  })

  it('states the lifecycle in words as well as in a badge — never colour alone', () => {
    renderView({ identity: identity({ status: 'reviewed' }) })
    expect(screen.getByText('reconciliation:statements.status.reviewed')).toBeInTheDocument()
    expect(screen.getByText('reconciliation:statements.statusExplain.reviewed')).toBeInTheDocument()
  })

  it('says a committed statement is read-only', () => {
    renderView({ identity: identity({ status: 'committed' }) })
    expect(screen.getByText('reconciliation:detail.completedReadonly')).toBeInTheDocument()
  })

  it('says an archived statement is read-only too', () => {
    renderView({ identity: identity({ status: 'archived' }) })
    expect(screen.getByText('reconciliation:detail.completedReadonly')).toBeInTheDocument()
  })

  it('does not claim read-only for a staging statement', () => {
    renderView()
    expect(screen.queryByText('reconciliation:detail.completedReadonly')).toBeNull()
  })

  it('formats the statement balances in the statement currency', () => {
    renderView()
    const summary = screen.getByRole('region', { name: 'reconciliation:detail.summary' })
    // Both statement balances, formatted by the shared money formatter.
    expect(within(summary).getAllByText(/RON/)).toHaveLength(2)
  })

  it('never prints a raw ISO date', () => {
    renderView()
    expect(document.body.textContent ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })
})

describe('StatementDetailView — the tally', () => {
  it('shows how many rows still need a decision', () => {
    renderView({ tally: { total: 6, open: 2, matched: 3, ignored: 1 } })
    const summary = screen.getByRole('region', { name: 'reconciliation:detail.summary' })
    expect(within(summary).getByText('reconciliation:detail.factOpen')).toBeInTheDocument()
    expect(within(summary).getByText('2')).toBeInTheDocument()
  })

  it('states the visible-versus-total scope of the list in words', () => {
    renderView({ visibleCount: 2, tally: { total: 6, open: 2, matched: 3, ignored: 1 } })
    expect(
      screen.getByText('reconciliation:detail.showingCount:{"visible":2,"total":6}'),
    ).toBeInTheDocument()
  })
})

describe('StatementDetailView — filtering and search', () => {
  it('offers exactly the four real filters', () => {
    renderView()
    expect(screen.getAllByRole('tab')).toHaveLength(4)
  })

  it('marks the active filter with aria-selected, not only with a colour', () => {
    renderView({ filter: 'ignored' })
    const selected = screen.getAllByRole('tab').filter((tab) => tab.getAttribute('aria-selected') === 'true')
    expect(selected).toHaveLength(1)
    expect(selected[0]).toHaveTextContent('reconciliation:detail.filter.ignored')
  })

  it('reports a filter change instead of owning the state', async () => {
    const { onFilterChange } = renderView()
    await userEvent.click(screen.getByRole('tab', { name: 'reconciliation:detail.filter.matched' }))
    expect(onFilterChange).toHaveBeenCalledWith('matched')
  })

  it('reports typing in the labelled search box', async () => {
    const { onSearchChange } = renderView()
    await userEvent.type(screen.getByLabelText('reconciliation:detail.search'), 'a')
    expect(onSearchChange).toHaveBeenCalledWith('a')
  })
})

describe('StatementDetailView — truncation is disclosed, separately', () => {
  it('says nothing extra when both reads were complete', () => {
    renderView()
    expect(screen.queryByText(/bounded\.lines/)).toBeNull()
    expect(screen.queryByText(/bounded\.candidates/)).toBeNull()
  })

  it('names the cap when only part of the statement was read', () => {
    renderView({ linesTruncated: true, loadedCount: 500 })
    expect(screen.getByText('reconciliation:bounded.lines:{"count":500}')).toBeInTheDocument()
  })

  it('warns separately that the suggestions may be incomplete', () => {
    renderView({ candidatesTruncated: true })
    expect(screen.getByText('reconciliation:bounded.candidates')).toBeInTheDocument()
    expect(screen.queryByText(/bounded\.lines/)).toBeNull()
  })
})

/**
 * Gate 9b-b.1 — a finalized statement is read-only, so the button must invite
 * the user to LOOK, not to reconcile. Same destination either way.
 */
describe('StatementDetailView — the reconcile action names what is possible', () => {
  it.each(['staging', 'reviewed'])('offers "Reconcile" while the statement is still %s', (status) => {
    renderView({ identity: identity({ status }) })
    expect(screen.getByRole('button', { name: /actions\.reconcile/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /viewReconciliation/ })).toBeNull()
  })

  it.each(['committed', 'archived'])('offers "View reconciliation" once %s', (status) => {
    renderView({ identity: identity({ status }) })
    expect(screen.getByRole('button', { name: /detail\.viewReconciliation/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /actions\.reconcile/ })).toBeNull()
  })

  it('keeps the same destination in both wordings', async () => {
    const mutable = renderView({ identity: identity({ status: 'staging' }) })
    await userEvent.click(screen.getByRole('button', { name: /actions\.reconcile/ }))
    expect(mutable.onReconcile).toHaveBeenCalledOnce()

    const readOnly = renderView({ identity: identity({ status: 'committed' }) })
    await userEvent.click(screen.getByRole('button', { name: /detail\.viewReconciliation/ }))
    expect(readOnly.onReconcile).toHaveBeenCalledOnce()
  })
})

/**
 * Gate 9b-b.1 — V1 printed "showing 6 of 6" beside "only the first 500 rows
 * were loaded". When the read was capped, the second number is the LOADED
 * count, and the sentence has to say so.
 */
describe('StatementDetailView — a capped set is never called a total', () => {
  it('uses the plain wording when the whole statement was loaded', () => {
    renderView({ visibleCount: 6, tally: { total: 6, open: 2, matched: 3, ignored: 1 } })
    expect(
      screen.getByText('reconciliation:detail.showingCount:{"visible":6,"total":6}'),
    ).toBeInTheDocument()
  })

  it('switches to the loaded-so-far wording when it was capped', () => {
    renderView({
      linesTruncated: true,
      loadedCount: 500,
      visibleCount: 500,
      tally: { total: 500, open: 120, matched: 300, ignored: 80 },
    })
    expect(
      screen.getByText('reconciliation:detail.showingCountTruncated:{"visible":500,"total":500}'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/detail\.showingCount:/)).toBeNull()
  })

  it('quotes the rows it loaded in the truncation notice, never the cap', () => {
    renderView({ linesTruncated: true, loadedCount: 500 })
    expect(screen.getByText('reconciliation:bounded.lines:{"count":500}')).toBeInTheDocument()
  })

  it('never shows the complete and the truncated wording together', () => {
    renderView({ linesTruncated: true, loadedCount: 500 })
    const text = document.body.textContent ?? ''
    const complete = text.includes('detail.showingCount:')
    const truncated = text.includes('detail.showingCountTruncated:')
    expect(complete && truncated).toBe(false)
  })

  it('publishes the lifecycle and the flags as data for the preview audit', () => {
    renderView({ identity: identity({ status: 'reviewed' }), linesTruncated: true, loadedCount: 500 })
    const surface = document.querySelector('[data-statement-surface="detail"]')
    expect(surface?.getAttribute('data-statement-lifecycle')).toBe('reviewed')
    expect(surface?.getAttribute('data-statement-readonly')).toBe('false')
    expect(surface?.getAttribute('data-lines-truncated')).toBe('true')
    expect(surface?.getAttribute('data-loaded-count')).toBe('500')
  })

  it('marks a committed statement read-only in the data too', () => {
    renderView({ identity: identity({ status: 'committed' }) })
    expect(
      document.querySelector('[data-statement-surface="detail"]')?.getAttribute('data-statement-readonly'),
    ).toBe('true')
  })
})

describe('StatementDetailView — navigation', () => {
  it('offers reconcile when the account is known', async () => {
    const { onReconcile } = renderView()
    await userEvent.click(screen.getByRole('button', { name: /actions\.reconcile/ }))
    expect(onReconcile).toHaveBeenCalledOnce()
  })

  it('hides reconcile rather than offering a dead control when the account is unknown', () => {
    renderView({ reconcileHref: null })
    expect(screen.queryByRole('button', { name: /actions\.reconcile/ })).toBeNull()
  })

  it('has exactly one h1 and section headings under it', () => {
    renderView()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThanOrEqual(2)
  })
})
