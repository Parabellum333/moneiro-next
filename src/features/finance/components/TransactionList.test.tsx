import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToastProvider } from '@/components/ui'
import type { AccountView, CategoryView, TransactionView } from '../model'

// t returns its key so assertions are language-independent.
// Track C, CI-C1 — no categorization rules in this surface.
// Track C, CI-C13 — no usage data here: categories keep their given order.
// Track C, CI-C2 — no tags in this surface.
vi.mock('@/features/finance/useTransactionTags', () => ({
  useTransactionTags: () => ({ data: undefined }),
  useSaveTransactionTags: () => ({ mutateAsync: async () => {} }),
}))
vi.mock('@/features/finance/useCategoryUsage', () => ({ useCategoryUsage: () => ({ data: undefined }) }))
vi.mock('@/features/finance/useCategorizationRules', () => ({
  useCategorizationRules: () => ({ data: [] }),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

/**
 * Archive mutation double: `mutate(id, { onSuccess, onError })` is recorded, and
 * the behaviour is chosen per test.
 *  - 'inflight' leaves the mutation running (isPending flips to true), which is
 *    what makes the double-submit guard observable;
 *  - 'error' replays a database refusal synchronously.
 */
type MutateOptions = { onSuccess?: () => void; onError?: (e: unknown) => void }
type ArchiveBehavior = 'inflight' | 'success' | 'error'

const archiveSpy = vi.fn<(id: string, options?: MutateOptions) => void>()
const restoreSpy = vi.fn<(id: string, options?: MutateOptions) => void>()
let archiveBehavior: ArchiveBehavior = 'inflight'
let restoreBehavior: ArchiveBehavior = 'inflight'
let archiveFailure: unknown = null
let restoreFailure: unknown = null

vi.mock('../useFinance', async () => {
  const { useState } = await import('react')
  const inert = () => ({ mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false, isError: false })
  return {
    useArchiveTransaction: () => {
      const [pending, setPending] = useState(false)
      return {
        isPending: pending,
        isError: false,
        mutate: (id: string, options?: MutateOptions) => {
          archiveSpy(id, options)
          if (archiveBehavior === 'error') {
            options?.onError?.(archiveFailure)
            return
          }
          if (archiveBehavior === 'success') {
            options?.onSuccess?.()
            return
          }
          setPending(true)
        },
      }
    },
    useRestoreTransaction: () => {
      const [pending, setPending] = useState(false)
      return {
        isPending: pending,
        isError: false,
        mutate: (id: string, options?: MutateOptions) => {
          restoreSpy(id, options)
          if (restoreBehavior === 'error') {
            options?.onError?.(restoreFailure)
            return
          }
          if (restoreBehavior === 'success') {
            options?.onSuccess?.()
            return
          }
          setPending(true)
        },
      }
    },
    // The edit modals are the real components, so their hooks must exist too.
    useCreateIncomeExpense: inert,
    useUpdateIncomeExpense: inert,
    useUpdateAdjustment: inert,
    useCreateTransfer: inert,
    useUpdateTransfer: inert,
  }
})

// Keep the edit modals real (their titles are what we assert) but free of
// network-backed dependencies. `useUpdateProfile` rides along because the
// real TransferFormModal reads the display mode (Gate 35), whose hook needs
// both profile functions.
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON' } }),
  useUpdateProfile: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@/features/fx/components/FxRateSelector', () => ({ FxRateSelector: () => null }))

import { TransactionList } from './TransactionList'

const wrapper = ({ children }: { children: ReactNode }) => (
  <ToastProvider dismissLabel="close">{children}</ToastProvider>
)

const accounts: AccountView[] = [
  {
    id: 'acc-1',
    name: 'Cont curent',
    type: 'checking',
    currency: 'RON',
    initial_balance: '0.0000',
    institution: null,
    include_in_net_worth: true,
    is_liability: false,
    available_for_spending: true,
    is_archived: false,
    balance: '1000.0000',
    overdraft_limit: null,
  },
  {
    id: 'acc-2',
    name: 'Economii',
    type: 'savings',
    currency: 'RON',
    initial_balance: '0.0000',
    institution: null,
    include_in_net_worth: true,
    is_liability: false,
    available_for_spending: false,
    is_archived: false,
    balance: '500.0000',
    overdraft_limit: null,
  },
]

const categories: CategoryView[] = [
  {
    id: 'cat-1',
    key: 'groceries',
    name: null,
    kind: 'expense',
    is_default: true,
    is_essential: true,
    is_archived: false,
  },
]

const expenseTxn: TransactionView = {
  id: 'txn-1',
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: 'acc-1',
  category_id: 'cat-1',
  amount: '125.5000',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: 'Kaufland',
  description: null,
  occurred_at: '2026-07-20',
  base_amount: '125.5000',
  is_archived: false,
}

const transferTxn: TransactionView = {
  id: 'txn-2',
  type: 'transfer',
  status: 'cleared',
  source: 'manual',
  account_id: 'acc-1',
  category_id: null,
  amount: '200.0000',
  currency: 'RON',
  to_account_id: 'acc-2',
  to_amount: '200.0000',
  to_currency: 'RON',
  merchant: null,
  description: 'Spre economii',
  occurred_at: '2026-07-21',
  base_amount: '200.0000',
  is_archived: false,
}

const archivedTxn: TransactionView = { ...expenseTxn, id: 'txn-archived', is_archived: true }

function renderList(transactions: TransactionView[] = [expenseTxn]) {
  return render(
    <TransactionList
      transactions={transactions}
      accounts={accounts}
      categories={categories}
      language="en"
    />,
    { wrapper },
  )
}

const archiveRowButton = (id = 'txn-1') =>
  screen.getByTestId(`txn-archive-${id}`)
const dialog = () => screen.getByRole('dialog')
const confirmButton = () =>
  within(dialog()).getByRole('button', { name: 'money:txn.archive' })

async function openArchiveDialog(id = 'txn-1') {
  await userEvent.click(archiveRowButton(id))
  return dialog()
}

describe('TransactionList — rândul și acțiunile lui', () => {
  beforeEach(() => {
    archiveSpy.mockClear()
    restoreSpy.mockClear()
    archiveBehavior = 'inflight'
    restoreBehavior = 'inflight'
    archiveFailure = null
    restoreFailure = null
  })

  it('afișează eticheta, categoria, data și suma formatată a tranzacției', () => {
    renderList()
    expect(screen.getByText('Kaufland')).toBeInTheDocument()
    expect(
      // Gate 8a.1 — the stored day is rendered in the UI locale, never as a
      // raw ISO string. The stored value itself is unchanged (`occurred_at`
      // above is still '2026-07-20').
      screen.getByText('money:categories.groceries · Jul 20, 2026'),
    ).toBeInTheDocument()
    // Decimal string formatted for display; the expense carries a minus sign.
    expect(screen.getByText('−RON 125.50')).toBeInTheDocument()
  })

  it('expune Editează și Arhivează cu nume accesibile', () => {
    renderList()
    const actions = screen.getByRole('group', { name: 'money:txn.actions' })
    expect(
      within(actions).getByRole('button', { name: 'money:txn.edit' }),
    ).toBeInTheDocument()
    expect(
      within(actions).getByRole('button', { name: 'money:txn.archive' }),
    ).toBeInTheDocument()
  })

  it('pentru un rând arhivat oferă exclusiv restaurarea, fără editare sau arhivare', () => {
    renderList([archivedTxn])
    const actions = screen.getByRole('group', { name: 'money:txn.actions' })
    expect(within(actions).getByRole('button', { name: 'money:txn.restore' })).toBeInTheDocument()
    expect(within(actions).queryByRole('button', { name: 'money:txn.edit' })).toBeNull()
    expect(within(actions).queryByRole('button', { name: 'money:txn.archive' })).toBeNull()
  })

  it('restaurează exact tranzacția arhivată după confirmare', async () => {
    renderList([archivedTxn])
    await userEvent.click(screen.getByTestId('txn-restore-txn-archived'))
    const d = screen.getByRole('dialog')
    expect(within(d).getByText('money:txn.restoreTitle')).toBeInTheDocument()
    expect(within(d).getByText('money:txn.restoreConfirm')).toBeInTheDocument()
    await userEvent.click(within(d).getByRole('button', { name: 'money:txn.restore' }))
    expect(restoreSpy).toHaveBeenCalledTimes(1)
    expect(restoreSpy.mock.calls[0]?.[0]).toBe('txn-archived')
    expect(archiveSpy).not.toHaveBeenCalled()
  })

  it('deschide dialogul de confirmare fără a arhiva nimic încă', async () => {
    renderList()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const d = await openArchiveDialog()
    expect(within(d).getByText('money:txn.archiveTitle')).toBeInTheDocument()
    expect(within(d).getByText('money:txn.archiveConfirm')).toBeInTheDocument()
    expect(archiveSpy).not.toHaveBeenCalled()
  })

  it('anularea dialogului de arhivare îl închide și nu declanșează mutația', async () => {
    renderList()
    const d = await openArchiveDialog()
    await userEvent.click(within(d).getByRole('button', { name: 'common:cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(archiveSpy).not.toHaveBeenCalled()
  })

  it('confirmarea arhivează exact o dată, cu id-ul tranzacției', async () => {
    renderList()
    await openArchiveDialog()
    await userEvent.click(confirmButton())
    expect(archiveSpy).toHaveBeenCalledTimes(1)
    expect(archiveSpy.mock.calls[0]?.[0]).toBe('txn-1')
  })

  it('blochează un al doilea click cât timp arhivarea este în curs', async () => {
    renderList()
    await openArchiveDialog()
    const confirm = confirmButton()
    await userEvent.click(confirm)
    expect(confirm).toBeDisabled()
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(confirm)
    expect(archiveSpy).toHaveBeenCalledTimes(1)
  })

  it('traduce refuzul unei tranzacții reconciliate și ține dialogul deschis', async () => {
    archiveBehavior = 'error'
    archiveFailure = {
      message: 'a reconciled transaction cannot change type, date or archived state',
    }
    renderList()
    const d = await openArchiveDialog()
    await userEvent.click(confirmButton())
    expect(within(d).getByText('money:txn.lockedReconciled')).toBeInTheDocument()
    expect(within(d).queryByText('common:saveError')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('Editează deschide formularul de venit/cheltuială pentru un rând obișnuit', async () => {
    renderList()
    await userEvent.click(screen.getByTestId('txn-edit-txn-1'))
    expect(screen.getByText('money:txn.editTitle')).toBeInTheDocument()
    expect(screen.queryByText('money:txn.editTransfer')).not.toBeInTheDocument()
  })

  it('Editează deschide formularul de transfer pentru un rând de transfer', async () => {
    renderList([expenseTxn, transferTxn])
    await userEvent.click(screen.getByTestId('txn-edit-txn-2'))
    expect(screen.getByText('money:txn.editTransfer')).toBeInTheDocument()
    expect(screen.queryByText('money:txn.editTitle')).not.toBeInTheDocument()
  })
})

/**
 * Premium 1.0 Gate 8a.1 — the phone layout of a transaction row. The visual
 * proof at real widths lives in `e2e/today-dashboard.spec.ts` (320px and
 * 390px, real Chromium layout); these assert the structural decisions that
 * make it possible, so a future refactor cannot silently undo them.
 */
describe('TransactionList — layout on a phone (Gate 8a.1)', () => {
  const row = () => screen.getByText('Kaufland').closest('li')!

  it('never truncates the category/date line — it wraps instead', () => {
    renderList()
    const meta = screen.getByText('money:categories.groceries · Jul 20, 2026')
    expect(meta.className).not.toContain('truncate')
  })

  it('never truncates the amount, and keeps its currency in the same element', () => {
    renderList()
    const amount = screen.getByText('−RON 125.50')
    expect(amount.className).not.toContain('truncate')
    expect(amount.className).toContain('shrink-0')
  })

  it('stacks the amount above the row actions on phones and restores the single line from sm up', () => {
    renderList()
    const amount = screen.getByText('−RON 125.50')
    const group = within(row()).getByRole('group', { name: 'money:txn.actions' })
    const column = amount.parentElement!
    expect(column).toBe(group.parentElement)
    expect(column.className).toContain('flex-col')
    expect(column.className).toContain('sm:flex-row')
  })

  it('keeps the full title reachable when the visible label is cut', () => {
    renderList()
    const label = screen.getByText('Kaufland')
    expect(label.className).toContain('truncate')
    expect(label).toHaveAttribute('title', 'Kaufland')
  })

  it('keeps edit and archive as sibling controls, never nested inside another interactive element', () => {
    renderList()
    const edit = screen.getByTestId('txn-edit-txn-1')
    expect(edit.closest('a')).toBeNull()
    expect(edit.parentElement?.closest('button')).toBeNull()
  })
})
