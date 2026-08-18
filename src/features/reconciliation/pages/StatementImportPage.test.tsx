import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * Premium 1.0 Gate 6 — behavioral coverage for the BackLink migration
 * (this page had no prior test file). Focused on the migrated control's
 * contract at the page's initial ("file") step, not the full multi-step
 * import flow (out of scope for this gate).
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1' } }),
}))
vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: 'h1' }),
  useAccounts: () => ({ data: [] }),
}))
vi.mock('../useStatementFile', () => ({
  useStatementFile: () => ({
    state: { status: 'idle' },
    process: vi.fn(),
    cancel: vi.fn(),
    reset: vi.fn(),
  }),
}))
vi.mock('../useReconciliation', () => ({
  useAddLines: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateImport: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useImportsWithHash: () => ({ data: [] }),
  // Gate 9b-a — the dedup set is now one bounded column, per account.
  useAccountFingerprints: () => ({ data: { rows: [], limit: 5000, loadedCount: 0, isTruncated: false } }),
}))

import { StatementImportPage } from './StatementImportPage'

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/app/money/statements/import']}>
      <StatementImportPage />
    </MemoryRouter>,
  )
}

describe('StatementImportPage — BackLink', () => {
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

  it('hides the decorative back-arrow icon from assistive tech', () => {
    renderPage()
    const link = screen.getByRole('link', { name: 'reconciliation:detail.back' })
    const icon = link.querySelector('svg')
    expect(icon).toHaveAttribute('aria-hidden', 'true')
  })
})
