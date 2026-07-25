import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

type WriteFn = (payload: unknown) => Promise<void>

// Stable stubs; each test tunes `mutateAsync` / `isPending` before rendering.
const createTxn = {
  mutateAsync: vi.fn<WriteFn>(async () => {}),
  isPending: false,
  isError: false,
}
const updateTxn = {
  mutateAsync: vi.fn<WriteFn>(async () => {}),
  isPending: false,
  isError: false,
}

vi.mock('../useFinance', () => ({
  useCreateIncomeExpense: () => createTxn,
  useUpdateIncomeExpense: () => updateTxn,
}))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { base_currency: 'RON' } }),
}))
// The rate picker has its own suite; here it must stay inert (and, in edit mode,
// absent altogether — the stored provenance is never re-asked).
vi.mock('@/features/fx/components/FxRateSelector', () => ({
  FxRateSelector: () => <div data-testid="fx-selector" />,
}))

import type { AccountView, CategoryView, TransactionView } from '../model'
import { TransactionFormModal } from './TransactionFormModal'

const anAccount: AccountView = {
  id: 'a1',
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
}

// Two RON accounts and one EUR — the EUR one must never be offered while
// editing a RON transaction.
const accounts: AccountView[] = [
  { ...anAccount, id: 'a1', name: 'Cont curent', currency: 'RON' },
  { ...anAccount, id: 'a2', name: 'Card', currency: 'RON', type: 'card' },
  { ...anAccount, id: 'a3', name: 'Cont euro', currency: 'EUR' },
]

const categories: CategoryView[] = [
  {
    id: 'c-groceries',
    key: 'groceries',
    name: null,
    kind: 'expense',
    is_default: true,
    is_essential: true,
    is_archived: false,
  },
  {
    id: 'c-custom',
    key: null,
    name: 'Cafea',
    kind: 'expense',
    is_default: false,
    is_essential: false,
    is_archived: false,
  },
  {
    id: 'c-salary',
    key: 'salary',
    name: null,
    kind: 'income',
    is_default: true,
    is_essential: false,
    is_archived: false,
  },
]

const expense: TransactionView = {
  id: 't-1',
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: 'a2',
  category_id: 'c-custom',
  amount: '123.4500',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: 'Linella',
  description: 'Cumparaturi de seara',
  occurred_at: '2026-05-04',
  base_amount: '123.4500',
  is_archived: false,
}

function renderModal(txn: TransactionView | null = null) {
  const onClose = vi.fn()
  render(
    <TransactionFormModal
      open
      onClose={onClose}
      accounts={accounts}
      categories={categories}
      txn={txn}
    />,
  )
  return { onClose }
}

const amountField = () => screen.getByLabelText('money:txn.amount')
const accountField = () => screen.getByLabelText('money:txn.account')
const categoryField = () => screen.getByLabelText('money:txn.category')
const merchantField = () => screen.getByLabelText('money:txn.merchant')
const descriptionField = () => screen.getByLabelText('money:txn.description')
const dateField = () => screen.getByLabelText('money:txn.date')
const saveButton = () => screen.getByRole('button', { name: 'common:save' })

beforeEach(() => {
  createTxn.mutateAsync = vi.fn<WriteFn>(async () => {})
  createTxn.isPending = false
  createTxn.isError = false
  updateTxn.mutateAsync = vi.fn<WriteFn>(async () => {})
  updateTxn.isPending = false
  updateTxn.isError = false
})

describe('TransactionFormModal — edit mode (F-01)', () => {
  it('pre-fills every field from the real transaction and titles itself as an edit', () => {
    renderModal(expense)

    expect(screen.getByRole('heading', { name: 'money:txn.editTitle' })).toBeInTheDocument()
    expect(amountField()).toHaveValue('123.4500')
    expect(accountField()).toHaveValue('a2')
    expect(categoryField()).toHaveValue('c-custom')
    expect(merchantField()).toHaveValue('Linella')
    expect(descriptionField()).toHaveValue('Cumparaturi de seara')
    expect(dateField()).toHaveValue('2026-05-04')
  })

  it('offers ONLY same-currency accounts, protecting the (account_id, currency) pair', () => {
    renderModal(expense)

    const options = within(accountField()).getAllByRole('option')
    expect(options).toHaveLength(2)
    expect(options.map((o) => o.textContent)).toEqual(['Cont curent · RON', 'Card · RON'])
    // The EUR account is not selectable: currency never moves on an edit.
    expect(screen.queryByText('Cont euro · EUR')).not.toBeInTheDocument()
    expect(screen.getByText('money:txn.sameCurrencyOnly')).toBeInTheDocument()
    // No rate is re-asked either — the stored FX provenance stays untouched.
    expect(screen.queryByTestId('fx-selector')).not.toBeInTheDocument()
  })

  it('submits the edited values as decimal strings through the UPDATE mutation', async () => {
    const { onClose } = renderModal(expense)

    await userEvent.clear(amountField())
    await userEvent.type(amountField(), '250,75') // comma decimal, normalized
    await userEvent.selectOptions(accountField(), 'a1')
    await userEvent.selectOptions(categoryField(), 'c-groceries')
    await userEvent.clear(merchantField())
    await userEvent.type(merchantField(), 'Kaufland')
    await userEvent.clear(descriptionField())
    await userEvent.type(descriptionField(), 'Cumparaturi de dimineata')
    fireEvent.change(dateField(), { target: { value: '2026-05-06' } })

    await userEvent.click(saveButton())

    await waitFor(() => expect(updateTxn.mutateAsync).toHaveBeenCalledTimes(1))
    expect(updateTxn.mutateAsync).toHaveBeenCalledWith({
      id: 't-1',
      input: {
        type: 'expense',
        accountId: 'a1',
        amount: '250.75',
        categoryId: 'c-groceries',
        merchant: 'Kaufland',
        description: 'Cumparaturi de dimineata',
        occurredAt: '2026-05-06',
      },
    })
    // The create path must stay untouched while editing.
    expect(createTxn.mutateAsync).not.toHaveBeenCalled()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('blocks the save on an invalid amount and never calls the update', async () => {
    const { onClose } = renderModal(expense)

    await userEvent.clear(amountField())
    await userEvent.type(amountField(), 'abc')
    await userEvent.click(saveButton())

    expect(await screen.findByText('money:validation.amountInvalid')).toBeInTheDocument()
    expect(updateTxn.mutateAsync).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('explains a receipt-owned refusal and stays open', async () => {
    updateTxn.mutateAsync = vi
      .fn<WriteFn>()
      .mockRejectedValue({ message: 'this transaction belongs to a receipt' })
    const { onClose } = renderModal(expense)

    await userEvent.clear(amountField())
    await userEvent.type(amountField(), '90')
    await userEvent.click(saveButton())

    expect(await screen.findByText('money:txn.lockedReceipt')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    // The raw database sentence is never shown to the user.
    expect(screen.queryByText(/belongs to a receipt/)).not.toBeInTheDocument()
  })

  it('disables the save button while the update is in flight (no double submit)', async () => {
    let settle!: () => void
    updateTxn.mutateAsync = vi
      .fn<WriteFn>()
      .mockReturnValue(new Promise<void>((resolve) => (settle = resolve)))
    renderModal(expense)

    const save = saveButton()
    await userEvent.click(save)
    expect(save).toBeDisabled()
    expect(save).toHaveAttribute('aria-busy', 'true')

    await userEvent.click(save) // a second click cannot fire
    expect(updateTxn.mutateAsync).toHaveBeenCalledTimes(1)

    await act(async () => {
      settle()
    })
  })

  it('keeps the save button disabled while the mutation reports pending', () => {
    updateTxn.isPending = true
    renderModal(expense)

    expect(saveButton()).toBeDisabled()
    expect(saveButton()).toHaveAttribute('aria-busy', 'true')
  })
})

describe('TransactionFormModal — create mode (no regression)', () => {
  it('uses the CREATE mutation, keeps every account and is not titled as an edit', async () => {
    const { onClose } = renderModal(null)

    expect(screen.queryByRole('heading', { name: 'money:txn.editTitle' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'money:txn.expense' })).toBeInTheDocument()
    // No transaction ⇒ no currency to protect: all accounts stay selectable.
    expect(within(accountField()).getAllByRole('option')).toHaveLength(3)
    expect(screen.queryByText('money:txn.sameCurrencyOnly')).not.toBeInTheDocument()

    await userEvent.type(amountField(), '10.50')
    fireEvent.change(dateField(), { target: { value: '2026-06-01' } })
    await userEvent.click(saveButton())

    await waitFor(() => expect(createTxn.mutateAsync).toHaveBeenCalledTimes(1))
    expect(createTxn.mutateAsync).toHaveBeenCalledWith({
      type: 'expense',
      accountId: 'a1',
      currency: 'RON',
      amount: '10.50',
      categoryId: null,
      merchant: null,
      description: null,
      occurredAt: '2026-06-01',
      status: 'cleared',
    })
    expect(updateTxn.mutateAsync).not.toHaveBeenCalled()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })
})
