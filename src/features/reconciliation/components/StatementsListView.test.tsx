import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { StatementsListView } from './StatementsListView'
import { exactCount, UNKNOWN_COUNT } from '../statementsModel'
import type { StatementRow } from '../statementsModel'

/**
 * Premium 1.0 Gate 9b-b — the Statements list surface.
 *
 * The view is pure, so these are behaviour tests on real markup: what a reader
 * can see, what a keyboard can reach, and — the part that matters most — what
 * the page refuses to claim when Gate 9b-a's reads were capped.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: 'en' },
  }),
}))

const row = (over: Partial<StatementRow> & Pick<StatementRow, 'id'>): StatementRow => ({
  href: `/app/money/statements/${over.id}`,
  accountId: 'acc-1',
  accountName: 'Everyday',
  currency: 'RON',
  format: 'CSV',
  fileName: 'march.csv',
  importedOn: '2026-03-04',
  importedLabel: '4 Mar 2026',
  status: 'staging',
  lineCount: exactCount(42),
  periodLabel: '1 Mar 2026 – 31 Mar 2026',
  ...over,
})

function renderView(over: Partial<Parameters<typeof StatementsListView>[0]> = {}) {
  const onImport = vi.fn()
  render(
    <MemoryRouter>
      <StatementsListView
        rows={[row({ id: 'i1' })]}
        isLoading={false}
        isError={false}
        importsTruncated={false}
        countsTruncated={false}
        hasAccounts
        onImport={onImport}
        {...over}
      />
    </MemoryRouter>,
  )
  return { onImport }
}

const table = () => screen.getByRole('table')
const bodyRow = (n: number) => {
  const found = within(table()).getAllByRole('row')[n]
  if (!found) throw new Error(`no row ${n}`)
  return found
}

describe('StatementsListView — states', () => {
  it('shows a skeleton while loading and no list', () => {
    renderView({ isLoading: true, rows: [] })
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('shows an error state rather than an empty list when the read failed', () => {
    renderView({ isError: true, rows: [] })
    expect(screen.getByText('errors:routeErrorTitle')).toBeInTheDocument()
    expect(screen.queryByText('reconciliation:statements.empty')).toBeNull()
  })

  it('distinguishes "nothing imported yet" from "the read failed"', () => {
    renderView({ rows: [] })
    expect(screen.getByText('reconciliation:statements.empty')).toBeInTheDocument()
    expect(screen.queryByText('errors:routeErrorTitle')).toBeNull()
  })

  it('explains, and disables importing, when there is no account to import into', () => {
    renderView({ hasAccounts: false })
    expect(screen.getByText('reconciliation:statements.needAccount')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /actions\.import/ })).toBeDisabled()
  })

  it('triggers the real import action', async () => {
    const { onImport } = renderView()
    await userEvent.click(screen.getByRole('button', { name: /actions\.import/ }))
    expect(onImport).toHaveBeenCalledOnce()
  })
})

describe('StatementsListView — what a row shows', () => {
  it('names the account, the currency, the status, the date, the file and the format', () => {
    renderView()
    const cells = within(bodyRow(1))
    expect(cells.getByText('Everyday')).toBeInTheDocument()
    expect(cells.getByText('RON')).toBeInTheDocument()
    expect(cells.getByText('reconciliation:statements.status.staging')).toBeInTheDocument()
    expect(cells.getByText('4 Mar 2026')).toBeInTheDocument()
    expect(cells.getByText('march.csv')).toBeInTheDocument()
    expect(cells.getByText('CSV')).toBeInTheDocument()
  })

  it('renders one row per lifecycle status without inventing any', () => {
    renderView({
      rows: [
        row({ id: 'a', status: 'staging' }),
        row({ id: 'b', status: 'reviewed' }),
        row({ id: 'c', status: 'committed' }),
        row({ id: 'd', status: 'archived' }),
      ],
    })
    for (const status of ['staging', 'reviewed', 'committed', 'archived']) {
      expect(screen.getAllByText(`reconciliation:statements.status.${status}`).length).toBeGreaterThan(0)
    }
  })

  it('gives every open link a name that says WHICH statement it opens', () => {
    renderView({ rows: [row({ id: 'a', accountName: 'Everyday' }), row({ id: 'b', accountName: 'Card' })] })
    expect(
      screen.getByRole('link', { name: 'reconciliation:statements.openNamed:{"account":"Everyday"}' }),
    ).toHaveAttribute('href', '/app/money/statements/a')
    expect(
      screen.getByRole('link', { name: 'reconciliation:statements.openNamed:{"account":"Card"}' }),
    ).toHaveAttribute('href', '/app/money/statements/b')
  })

  it('shows a dash, not a crash, for an account it cannot name', () => {
    renderView({ rows: [row({ id: 'a', accountName: null })] })
    expect(within(bodyRow(1)).getAllByText('—').length).toBeGreaterThan(0)
  })

  it('never prints a raw ISO date', () => {
    renderView()
    expect(table().textContent ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })
})

describe('StatementsListView — counts are exact or unknown, never guessed', () => {
  it('prints the number when the scan proved it', () => {
    renderView({ rows: [row({ id: 'a', lineCount: exactCount(42) })] })
    expect(within(bodyRow(1)).getByText('42')).toBeInTheDocument()
  })

  it('prints an exact zero for a proved-empty statement', () => {
    renderView({ rows: [row({ id: 'a', lineCount: exactCount(0) })] })
    expect(within(bodyRow(1)).getByText('0')).toBeInTheDocument()
  })

  it('says "unknown" — not zero — when the scan could not finish', () => {
    renderView({ rows: [row({ id: 'a', lineCount: UNKNOWN_COUNT })], countsTruncated: true })
    expect(within(bodyRow(1)).getByText('reconciliation:bounded.unknownCount')).toBeInTheDocument()
    expect(within(bodyRow(1)).queryByText('0')).toBeNull()
  })
})

describe('StatementsListView — truncation is disclosed', () => {
  it('says nothing extra when both reads were complete', () => {
    renderView()
    expect(screen.queryByText(/bounded\.imports/)).toBeNull()
    expect(screen.queryByText(/bounded\.lineCounts/)).toBeNull()
  })

  it('quotes how many statements were LOADED, never the cap', () => {
    // Gate 9b-b.1: quoting the cap over a smaller rendered set was the V1
    // contradiction — "the 200 most recent" printed above five rows.
    renderView({ importsTruncated: true, rows: [row({ id: 'a' }), row({ id: 'b' })] })
    expect(screen.getByText('reconciliation:bounded.imports:{"count":2}')).toBeInTheDocument()
  })

  it('explains the unknown counts when the count scan was capped', () => {
    renderView({ countsTruncated: true })
    expect(screen.getByText('reconciliation:bounded.lineCounts')).toBeInTheDocument()
  })
})

describe('StatementsListView — structure', () => {
  it('has exactly one h1', () => {
    renderView()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('gives the table a caption and real column headers', () => {
    renderView()
    expect(within(table()).getByText('reconciliation:statements.tableCaption')).toBeInTheDocument()
    expect(within(table()).getAllByRole('columnheader').length).toBe(6)
  })

  it('makes each row header the account, so a cell is announced with its statement', () => {
    renderView()
    expect(within(bodyRow(1)).getByRole('rowheader')).toHaveTextContent('Everyday')
  })

  it('renders the phone cards from the same rows, each a single link', () => {
    renderView({ rows: [row({ id: 'a' }), row({ id: 'b' })] })
    const cards = screen.getAllByRole('listitem')
    expect(cards).toHaveLength(2)
    for (const card of cards) {
      expect(within(card).getAllByRole('link')).toHaveLength(1)
    }
  })
})
