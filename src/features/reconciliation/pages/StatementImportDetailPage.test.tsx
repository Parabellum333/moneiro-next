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
vi.mock('../useReconciliation', () => ({
  useStatementImports: () => ({
    data: [{ id: 'imp1', account_id: 'a1', format: 'csv', status: 'staging', file_name: 'statement.csv' }],
    isLoading: false,
  }),
  useStatementLines: () => ({ data: [], isLoading: false }),
  useStatementMatches: () => ({ data: [] }),
  useTransactionEffects: () => ({ data: [] }),
  useReconciliations: () => ({ data: [] }),
  useReconciliationItems: () => ({ data: [] }),
}))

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
