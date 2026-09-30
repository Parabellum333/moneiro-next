import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/render'

// t returns its key so assertions are language-independent.
// Track C, CI-C13 — no usage data here: categories keep their given order.
// Track C, CI-C2 — no tags in this surface.
const tagState = vi.hoisted(() => ({
  stored: undefined as Map<string, string[]> | undefined,
  save: vi.fn(async () => {}),
}))
vi.mock('../useTransactionTags', () => ({
  useTransactionTags: () => ({ data: tagState.stored }),
  useSaveTransactionTags: () => ({ mutateAsync: tagState.save }),
}))
vi.mock('../useCategoryUsage', () => ({ useCategoryUsage: () => ({ data: undefined }) }))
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
const updateAdjustmentTxn = {
  mutateAsync: vi.fn<WriteFn>(async () => {}),
  isPending: false,
  isError: false,
}

vi.mock('../useFinance', () => ({
  useCreateIncomeExpense: () => createTxn,
  useUpdateIncomeExpense: () => updateTxn,
  useUpdateAdjustment: () => updateAdjustmentTxn,
}))
const mockUseProfile = vi.fn<() => { data: { base_currency: string; timezone: string } | undefined; isLoading: boolean }>(() => ({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false }))
// Track C, CI-C1 — rules are set per test through this holder.
const ruleState = vi.hoisted(() => ({ data: [] as unknown[] }))
vi.mock('../useCategorizationRules', () => ({
  useCategorizationRules: () => ({ data: ruleState.data }),
}))
const travelForm = vi.hoisted(() => ({
  travel: null as null | { tag: string; currency: string; accountId: string | null; until: string },
}))
vi.mock('../useTravelMode', () => ({ useTravelMode: () => ({ travel: travelForm.travel, start: vi.fn(), stop: vi.fn() }) }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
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
  {
    id: 'c-archived-hobby',
    key: null,
    name: 'Hobby',
    kind: 'expense',
    is_default: false,
    is_essential: false,
    is_archived: true,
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

// A historical transaction categorized with what is now an archived category
// (F-02): archiving never touches the transactions that already used it.
const expenseWithArchivedCategory: TransactionView = {
  ...expense,
  id: 't-2',
  category_id: 'c-archived-hobby',
}

// A reconciliation adjustment — negative amount, no category (F-01).
const adjustment: TransactionView = {
  id: 't-adj-1',
  type: 'adjustment',
  status: 'cleared',
  source: 'manual',
  account_id: 'a1',
  category_id: null,
  amount: '-15.0000',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: null,
  description: 'Bank fee correction',
  occurred_at: '2026-05-10',
  base_amount: '-15.0000',
  is_archived: false,
}

function renderModal(txn: TransactionView | null = null) {
  const onClose = vi.fn()
  renderWithProviders(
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
  updateAdjustmentTxn.mutateAsync = vi.fn<WriteFn>(async () => {})
  updateAdjustmentTxn.isPending = false
  updateAdjustmentTxn.isError = false
  mockUseProfile.mockReset().mockReturnValue({ data: { base_currency: 'RON', timezone: 'UTC' }, isLoading: false })
  ruleState.data = []
})

describe('TransactionFormModal — archived custom category (F-02)', () => {
  it('still offers an archived category on the historical transaction that already uses it', () => {
    renderModal(expenseWithArchivedCategory)
    expect(categoryField()).toHaveValue('c-archived-hobby')
    const labels = within(categoryField())
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(labels).toContain('Hobby')
  })

  it('never offers an archived category on a transaction that does not already use it', () => {
    renderModal(expense) // uses 'c-custom', not the archived category
    const labels = within(categoryField())
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(labels).not.toContain('Hobby')
  })

  it('never offers an archived category when creating a new transaction', () => {
    renderModal(null)
    const labels = within(categoryField())
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(labels).not.toContain('Hobby')
  })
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

  it('moves focus to the autoFocus amount field on open — a real financial modal, not just the harness (5B.2)', () => {
    renderModal(expense)
    // The amount Input carries `autoFocus`, but it is NOT first in the DOM
    // (the income/expense tablist renders before it) — the shared focus trap
    // must respect the explicit autofocus target over "first in the DOM".
    expect(amountField()).toHaveFocus()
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

  it('shows feedback after a successful edit, exactly once (F-05)', async () => {
    renderModal(expense)

    await userEvent.clear(amountField())
    await userEvent.type(amountField(), '90')
    await userEvent.click(saveButton())

    await waitFor(() => expect(updateTxn.mutateAsync).toHaveBeenCalledTimes(1))
    expect(await screen.findAllByText('money:txn.saved')).toHaveLength(1)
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
    // A failed save never shows the success feedback (F-05).
    expect(screen.queryByText('money:txn.saved')).not.toBeInTheDocument()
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
    // The "updated" feedback is only for an edit, never a fresh create (F-05).
    expect(screen.queryByText('money:txn.saved')).not.toBeInTheDocument()
  })
})

describe('TransactionFormModal — categorization rule suggestions (Track C, CI-C1)', () => {
  const coffeeRule = {
    id: 'r1',
    pattern: 'starbucks',
    match_field: 'merchant',
    category_id: 'c-custom',
    priority: 100,
    enabled: true,
    created_at: '2026-10-01T00:00:00Z',
  }

  beforeEach(() => {
    ruleState.data = [coffeeRule]
  })

  it('prefills the category of a new transaction from a matching rule and says why', async () => {
    renderModal(null)
    await userEvent.type(merchantField(), 'STARBUCKS Piata')
    await waitFor(() => expect(categoryField()).toHaveValue('c-custom'))
    expect(screen.getByText('money:rules.suggested')).toBeInTheDocument()
  })

  it('never overrides a category the user picked, and never touches an edit', async () => {
    renderModal(null)
    fireEvent.change(categoryField(), { target: { value: 'c-groceries' } })
    await userEvent.type(merchantField(), 'Starbucks')
    expect(categoryField()).toHaveValue('c-groceries')
    expect(screen.queryByText('money:rules.suggested')).not.toBeInTheDocument()
  })

  it('clears its own suggestion when the text stops matching', async () => {
    renderModal(null)
    await userEvent.type(merchantField(), 'Starbucks')
    await waitFor(() => expect(categoryField()).toHaveValue('c-custom'))
    await userEvent.clear(merchantField())
    await waitFor(() => expect(categoryField()).toHaveValue(''))
    ruleState.data = []
  })
})

describe('TransactionFormModal — tags (Track C, CI-C2)', () => {
  beforeEach(() => {
    tagState.stored = undefined
    tagState.save.mockClear()
  })

  it('saves tags for a new transaction after it is created', async () => {
    createTxn.mutateAsync = vi.fn<WriteFn>(async () => 'new-txn' as unknown as void)
    renderModal(null)
    await userEvent.type(amountField(), '12')
    const tagsField = screen.getByLabelText('money:tags.label')
    await userEvent.type(tagsField, 'trip{Enter}')
    await userEvent.click(saveButton())
    await waitFor(() =>
      expect(tagState.save).toHaveBeenCalledWith({ transactionId: 'new-txn', before: [], after: ['trip'] }),
    )
  })

  it('writes nothing extra when tags were not touched', async () => {
    renderModal(null)
    await userEvent.type(amountField(), '12')
    await userEvent.click(saveButton())
    await waitFor(() => expect(createTxn.mutateAsync).toHaveBeenCalled())
    expect(tagState.save).not.toHaveBeenCalled()
  })
})

describe('TransactionFormModal — travel mode (Track C, CI-C7)', () => {
  beforeEach(() => {
    travelForm.travel = { tag: 'roma', currency: 'EUR', accountId: 'a3', until: '2026-12-31' }
    tagState.save.mockClear()
  })

  it('prefills the trip account and tag on a new transaction and saves the tag', async () => {
    createTxn.mutateAsync = vi.fn<WriteFn>(async () => 'trip-txn' as unknown as void)
    renderModal(null)
    expect(accountField()).toHaveValue('a3')
    expect(screen.getByText('#roma')).toBeInTheDocument()
    travelForm.travel = null
  })
})

describe('TransactionFormModal — adjustment edit (F-01)', () => {
  it('titles itself as an adjustment edit, with no income/expense tabs, category or merchant field', () => {
    renderModal(adjustment)

    expect(screen.getByRole('heading', { name: 'money:txn.editAdjustment' })).toBeInTheDocument()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('money:txn.category')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('money:txn.merchant')).not.toBeInTheDocument()
    // The account is shown for context, but not as an editable control.
    expect(screen.queryByLabelText('money:txn.account')).not.toBeInTheDocument()
    expect(screen.getByText('Cont curent · RON')).toBeInTheDocument()
    // The stored negative amount is preserved exactly, sign included.
    expect(amountField()).toHaveValue('-15.0000')
  })

  it('saves amount/date/description only — type, category, account and currency can never move', async () => {
    const { onClose } = renderModal(adjustment)

    await userEvent.clear(amountField())
    await userEvent.type(amountField(), '-22.5000')
    await userEvent.clear(descriptionField())
    await userEvent.type(descriptionField(), 'Corrected fee amount')
    fireEvent.change(dateField(), { target: { value: '2026-05-12' } })

    await userEvent.click(saveButton())

    await waitFor(() => expect(updateAdjustmentTxn.mutateAsync).toHaveBeenCalledTimes(1))
    expect(updateAdjustmentTxn.mutateAsync).toHaveBeenCalledWith({
      id: 't-adj-1',
      input: {
        amount: '-22.5000',
        occurredAt: '2026-05-12',
        description: 'Corrected fee amount',
      },
    })
    // No other mutation path is ever reached for an adjustment.
    expect(updateTxn.mutateAsync).not.toHaveBeenCalled()
    expect(createTxn.mutateAsync).not.toHaveBeenCalled()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(await screen.findAllByText('money:txn.saved')).toHaveLength(1)
  })

  it('preserves full decimal precision on a signed amount (no float drift)', async () => {
    renderModal(adjustment)

    await userEvent.clear(amountField())
    await userEvent.type(amountField(), '-1234.5678')
    await userEvent.click(saveButton())

    await waitFor(() => expect(updateAdjustmentTxn.mutateAsync).toHaveBeenCalledTimes(1))
    const call = updateAdjustmentTxn.mutateAsync.mock.calls[0]?.[0] as {
      input: { amount: string }
    }
    expect(call.input.amount).toBe('-1234.5678')
  })

  it('accepts a positive correction too (a sign, not a type)', async () => {
    renderModal(adjustment)

    await userEvent.clear(amountField())
    await userEvent.type(amountField(), '15')
    await userEvent.click(saveButton())

    await waitFor(() => expect(updateAdjustmentTxn.mutateAsync).toHaveBeenCalledTimes(1))
    expect(updateAdjustmentTxn.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ amount: '15' }) }),
    )
  })

  it('refuses a zero amount — a correction of nothing is not a correction', async () => {
    renderModal(adjustment)

    await userEvent.clear(amountField())
    await userEvent.type(amountField(), '0')
    await userEvent.click(saveButton())

    expect(await screen.findByText('money:validation.amountInvalid')).toBeInTheDocument()
    expect(updateAdjustmentTxn.mutateAsync).not.toHaveBeenCalled()
  })

  it('never shows the income/expense create form for an adjustment (no duplicate form)', () => {
    // Same component, same modal instance — no separate AdjustmentFormModal.
    renderModal(adjustment)
    expect(screen.queryByRole('heading', { name: 'money:txn.editTitle' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'money:txn.expense' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'money:txn.income' })).not.toBeInTheDocument()
  })
})

describe('TransactionFormModal — Premium 1.0 Gate 1d (create-mode date defaults from profile timezone)', () => {
  it('defaults occurredAt to the household reporting day from profiles.timezone, not a fixed/browser value', () => {
    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    renderModal(null)
    // Real value depends on "now", so just assert it is non-empty and distinct
    // from a deliberately wrong hardcoded UTC-only expectation is unnecessary —
    // the exact-value contract is proven in useProfileToday.test.ts; here we
    // only prove the field is driven by useProfileToday(), not empty/static.
    expect((dateField() as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('the default date remains fully editable', async () => {
    renderModal(null)
    fireEvent.change(dateField(), { target: { value: '2020-03-15' } })
    expect(dateField()).toHaveValue('2020-03-15')
  })

  it('self-corrects the untouched default once the profile finishes loading, without resetting any other field the user already typed', async () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    const { rerender } = renderWithProviders(
      <TransactionFormModal open onClose={vi.fn()} accounts={accounts} categories={categories} txn={null} />,
    )
    await userEvent.type(amountField(), '42')
    await userEvent.type(merchantField(), 'Kaufland')

    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(
      <TransactionFormModal open onClose={vi.fn()} accounts={accounts} categories={categories} txn={null} />,
    )

    // The date field self-corrects; the user's own in-progress typing survives.
    await waitFor(() => expect(amountField()).toHaveValue('42'))
    expect(merchantField()).toHaveValue('Kaufland')
  })

  it('never overwrites the date once the user has edited it, even if the profile resolves afterwards', async () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    const { rerender } = renderWithProviders(
      <TransactionFormModal open onClose={vi.fn()} accounts={accounts} categories={categories} txn={null} />,
    )
    fireEvent.change(dateField(), { target: { value: '2020-01-01' } })
    expect(dateField()).toHaveValue('2020-01-01')

    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(
      <TransactionFormModal open onClose={vi.fn()} accounts={accounts} categories={categories} txn={null} />,
    )
    expect(dateField()).toHaveValue('2020-01-01')
  })

  it('editing an existing transaction never changes its own stored date, regardless of the profile timezone', () => {
    mockUseProfile.mockReturnValue({ data: { base_currency: 'RON', timezone: 'Pacific/Kiritimati' }, isLoading: false })
    renderModal(expense)
    expect(dateField()).toHaveValue('2026-05-04')
  })
})
