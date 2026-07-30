import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { AccountView } from '@/features/finance/model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, opts?: Record<string, unknown>) => (opts ? `${k}:${JSON.stringify(opts)}` : k), i18n: { language: 'en' } }),
}))

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useParams: () => ({ accountId: 'acc-1' }) }
})

const gate = vi.hoisted(() => ({
  checkActiveCount: vi.fn(() => true),
  handleError: vi.fn(() => false),
  dialogProps: null as Record<string, unknown> | null,
}))
vi.mock('@/features/billing/usePlanLimitGate', () => ({
  usePlanLimitGate: () => gate,
}))
vi.mock('@/features/billing/components/PlanLimitDialog', () => ({
  PlanLimitDialog: (props: { feature: string }) => <div data-testid="plan-limit-dialog">{props.feature}</div>,
}))

vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: [account], isLoading: false }),
}))

vi.mock('../components/AdjustmentModal', () => ({
  AdjustmentModal: () => null,
}))

const recon = vi.hoisted(() => ({
  useCompleteReconciliation: vi.fn(),
}))
vi.mock('../useReconciliation', () => ({
  useReconciliations: () => ({ data: [current], isLoading: false }),
  useStatementMatches: () => ({ data: [] }),
  useTransactionEffects: () => ({ data: [] }),
  useStatementLines: () => ({ data: [] }),
  useStatementImports: () => ({ data: [] }),
  useReconciliationAudit: () => ({ data: [] }),
  useCreateReconciliation: () => ({ mutate: vi.fn(), isPending: false }),
  useCompleteReconciliation: recon.useCompleteReconciliation,
  useReopenReconciliation: () => ({ mutate: vi.fn(), isPending: false }),
}))

import { ReconcilePage } from './ReconcilePage'

const account: AccountView = {
  id: 'acc-1', name: 'Cash', type: 'cash', currency: 'RON', initial_balance: '0',
  institution: null, include_in_net_worth: true, is_liability: false,
  available_for_spending: true, is_archived: false, balance: '0', overdraft_limit: null,
}

// Balanced (canComplete=true): opening === closing, no import, no movements.
const current = {
  id: 'recon-1', account_id: 'acc-1', status: 'draft',
  statement_opening_balance: '0', statement_closing_balance: '0',
  import_id: null, completed_at: null, created_at: '2026-07-01T00:00:00Z',
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/app/money/acc-1/reconcile']}>
      <ReconcilePage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  gate.checkActiveCount.mockReset().mockReturnValue(true)
  gate.handleError.mockReset().mockReturnValue(false)
  gate.dialogProps = null
  recon.useCompleteReconciliation.mockReset().mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false })
})

describe('ReconcilePage — entitlement limit gate (6A.3b, statement imports)', () => {
  it('never runs a client-side pre-check — checkActiveCount is never called for statement imports', async () => {
    const mutateAsync = vi.fn().mockResolvedValue(undefined)
    recon.useCompleteReconciliation.mockReturnValue({ mutateAsync, isPending: false })

    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:reconcile.finalize' }))
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith('recon-1'))

    expect(gate.checkActiveCount).not.toHaveBeenCalled()
  })

  it('a server-side monthly-quota rejection opens the dialog via handleError', async () => {
    const rejection = { code: 'MN001', message: 'entitlement_limit_exceeded' }
    const mutateAsync = vi.fn().mockRejectedValue(rejection)
    recon.useCompleteReconciliation.mockReturnValue({ mutateAsync, isPending: false })
    gate.handleError.mockReturnValue(true)

    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:reconcile.finalize' }))

    await waitFor(() => expect(gate.handleError).toHaveBeenCalledWith(rejection))
    expect(screen.queryByText('reconciliation:reconcile.cannotFinalize')).not.toBeInTheDocument()
  })

  it('an unrelated finalize error keeps using the existing generic error handling', async () => {
    const mutateAsync = vi.fn().mockRejectedValue(new Error('network down'))
    recon.useCompleteReconciliation.mockReturnValue({ mutateAsync, isPending: false })
    gate.handleError.mockReturnValue(false)

    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:reconcile.finalize' }))

    await waitFor(() => expect(gate.handleError).toHaveBeenCalled())
    expect(screen.queryByTestId('plan-limit-dialog')).not.toBeInTheDocument()
    expect(screen.getByText('reconciliation:reconcile.cannotFinalize')).toBeInTheDocument()
  })
})
