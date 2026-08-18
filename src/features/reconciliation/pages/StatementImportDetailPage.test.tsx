import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * Premium 1.0 Gate 6 — behavioral coverage for the BackLink migration
 * (this page had no prior test file). The BackLink only renders once a
 * matching import is found (see StatementImportDetailPage.tsx's own
 * `!imp` early-return), so this fixture provides one.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useParams: () => ({ importId: 'imp1' }), useNavigate: () => vi.fn() }
})

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: 'h1' }),
  useAccounts: () => ({ data: [] }),
  useCategories: () => ({ data: [] }),
  useTransactions: () => ({ data: [] }),
}))
// Gate 9b-a — the page fetches its import BY ID, and every list it reads is a
// `BoundedList` ({ rows, limit, loadedCount, isTruncated }).
const truncated = vi.hoisted(() => ({ lines: false }))
vi.mock('../useReconciliation', () => {
  const empty = { rows: [], limit: 100, loadedCount: 0, isTruncated: false }
  return {
    useStatementImport: () => ({
      data: { id: 'imp1', account_id: 'a1', format: 'csv', status: 'staging', file_name: 'statement.csv' },
      isLoading: false,
    }),
    useStatementLines: () => ({ data: { ...empty, isTruncated: truncated.lines }, isLoading: false }),
    useStatementMatches: () => ({ data: empty }),
    useTransactionEffects: () => ({ data: empty }),
    useReconciliations: () => ({ data: empty }),
    useReconciliationItems: () => ({ data: empty }),
  }
})

import { StatementImportDetailPage } from './StatementImportDetailPage'

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/app/money/statements/imp1']}>
      <StatementImportDetailPage />
    </MemoryRouter>,
  )
}

describe('StatementImportDetailPage — BackLink', () => {
  it('renders a real link back to the statements list with the correct destination and accessible name', () => {
    renderPage()
    const link = screen.getByRole('link', { name: 'reconciliation:detail.back' })
    expect(link.tagName).toBe('A')
    expect(link).toHaveAttribute('href', '/app/money/statements')
  })

  it('is keyboard-focusable', () => {
    renderPage()
    const link = screen.getByRole('link', { name: 'reconciliation:detail.back' })
    link.focus()
    expect(link).toHaveFocus()
  })

  it('renders exactly one h1 alongside the BackLink', () => {
    renderPage()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })
})

/** Gate 9b-a — a capped page of statement rows is never shown as the whole
 *  statement. */
describe('StatementImportDetailPage — bounded reads are disclosed', () => {
  it('says nothing extra when the whole import fits', () => {
    truncated.lines = false
    renderPage()
    expect(screen.queryByText(/reconciliation:bounded\.lines/)).toBeNull()
  })

  it('states that only part of the statement is on the page when the read was capped', () => {
    truncated.lines = true
    renderPage()
    expect(screen.getByText(/reconciliation:bounded\.lines/)).toBeInTheDocument()
    truncated.lines = false
  })
})
