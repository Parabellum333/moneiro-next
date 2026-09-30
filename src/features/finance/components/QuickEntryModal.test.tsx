import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import type { AccountView, CategoryView } from '../model'

/** Track C, CI-C3 — one-tap quick add. */

const create = vi.hoisted(() => ({ mutateAsync: vi.fn(async () => {}), isPending: false }))
// Track C, CI-C13 — no usage data here: categories keep their given order.
const usage = vi.hoisted(() => ({ data: undefined as Map<string, number> | undefined }))
vi.mock('../useCategoryUsage', () => ({ useCategoryUsage: () => ({ data: usage.data }) }))
vi.mock('../useFinance', () => ({ useCreateIncomeExpense: () => create }))
const templates = vi.hoisted(() => ({
  data: [] as unknown[],
  create: vi.fn(async () => {}),
  remove: vi.fn(),
}))
vi.mock('../useTemplates', () => ({
  useTemplates: () => ({ data: templates.data }),
  useCreateTemplate: () => ({ mutateAsync: templates.create, isPending: false }),
  useDeleteTemplate: () => ({ mutate: templates.remove }),
}))
const travelState = vi.hoisted(() => ({
  travel: null as null | { tag: string; currency: string; accountId: string | null; until: string },
  saveTags: vi.fn(async () => {}),
}))
vi.mock('../useTravelMode', () => ({ useTravelMode: () => ({ travel: travelState.travel, start: vi.fn(), stop: vi.fn() }) }))
vi.mock('../useTransactionTags', () => ({ useSaveTransactionTags: () => ({ mutateAsync: travelState.saveTags }) }))
vi.mock('@/features/profile/useProfileToday', () => ({ useProfileToday: () => '2026-10-10' }))

import { QuickEntryModal } from './QuickEntryModal'

const account = (over: Partial<AccountView> & { id: string }): AccountView =>
  ({
    name: 'Cont',
    type: 'checking',
    currency: 'MDL',
    initial_balance: '0',
    institution: null,
    include_in_net_worth: true,
    is_liability: false,
    available_for_spending: true,
    is_archived: false,
    overdraft_limit: null,
    balance: '0',
    ...over,
  }) as AccountView

const categories: CategoryView[] = [
  { id: 'food', key: null, name: 'Mâncare', kind: 'expense', is_default: false, is_essential: true, is_archived: false },
  { id: 'coffee', key: null, name: 'Cafea', kind: 'expense', is_default: false, is_essential: false, is_archived: false },
  { id: 'salary', key: null, name: 'Salariu', kind: 'income', is_default: false, is_essential: false, is_archived: false },
]

function renderQuick(accounts = [account({ id: 'card', name: 'Card' }), account({ id: 'eur', currency: 'EUR' })]) {
  const onOpenFullForm = vi.fn()
  const onClose = vi.fn()
  const view = renderWithProviders(
    <QuickEntryModal
      open
      onClose={onClose}
      householdId={null}
      baseCurrency="MDL"
      accounts={accounts}
      categories={categories}
      onOpenFullForm={onOpenFullForm}
    />,
  )
  return { ...view, onOpenFullForm, onClose }
}

const press = (...keys: string[]) => {
  for (const key of keys) fireEvent.click(screen.getByRole('button', { name: key }))
}

describe('QuickEntryModal', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    create.mutateAsync.mockClear()
    templates.data = []
    usage.data = undefined
    travelState.travel = null
    travelState.saveTags.mockClear()
    templates.create.mockClear()
    templates.remove.mockClear()
  })

  it('saves an expense from the keypad and a tapped category, dated today', async () => {
    const { onClose } = renderQuick()
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    press('4', '5', 'Decimal separator', '5')
    expect(screen.getByTestId('quick-amount')).toHaveTextContent('45.5 MDL')
    fireEvent.click(screen.getByRole('button', { name: 'Cafea' }))
    expect(screen.getByRole('button', { name: 'Cafea' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(save)
    await waitFor(() =>
      expect(create.mutateAsync).toHaveBeenCalledWith({
        type: 'expense',
        accountId: 'card',
        currency: 'MDL',
        amount: '45.5',
        categoryId: 'coffee',
        merchant: null,
        description: null,
        occurredAt: '2026-10-10',
        status: 'cleared',
      }),
    )
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('switches to income categories and offers only base-currency accounts', () => {
    renderQuick()
    expect(screen.queryByRole('button', { name: 'Salariu' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Income' }))
    expect(screen.getByRole('button', { name: 'Salariu' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Account')).toBeNull() // only one MDL account: no picker
  })

  it('deletes digits and points to the full form when no base-currency account exists', () => {
    renderQuick()
    press('7', 'Delete last digit')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    const { onOpenFullForm } = renderQuick([account({ id: 'eur', currency: 'EUR' })])
    expect(screen.getByText(/Quick add uses your MDL accounts/)).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Full form' }).at(-1)!)
    expect(onOpenFullForm).toHaveBeenCalled()
  })

  it('fills the keypad from a template, then saves only on an explicit tap (Track C, CI-C6)', async () => {
    templates.data = [
      { id: 't1', name: 'Cafea mare', type: 'expense', amount: '45.5000', currency: 'MDL', account_id: 'card', category_id: 'coffee', merchant: null, position: 0 },
      { id: 't2', name: 'Euro', type: 'expense', amount: '5.0000', currency: 'EUR', account_id: 'eur', category_id: null, merchant: null, position: 1 },
    ]
    renderQuick()
    expect(screen.queryByRole('button', { name: /Euro/ })).toBeNull() // foreign-currency template hidden
    fireEvent.click(screen.getByRole('button', { name: /Cafea mare/ }))
    expect(screen.getByTestId('quick-amount')).toHaveTextContent('45.5 MDL')
    expect(screen.getByRole('button', { name: 'Cafea' })).toHaveAttribute('aria-pressed', 'true')
    expect(create.mutateAsync).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Manage' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete template Cafea mare' }))
    expect(templates.remove).toHaveBeenCalledWith('t1')
  })

  it('saves the current entry as a named template', async () => {
    renderQuick()
    press('1', '2')
    fireEvent.click(screen.getByRole('button', { name: 'Mâncare' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save as template' }))
    expect(screen.getByLabelText('Template name')).toHaveValue('Mâncare')
    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))
    await waitFor(() =>
      expect(templates.create).toHaveBeenCalledWith({
        name: 'Mâncare',
        type: 'expense',
        amount: '12',
        currency: 'MDL',
        accountId: 'card',
        categoryId: 'food',
      }),
    )
  })

  it('lists the most used categories first (Track C, CI-C13)', () => {
    usage.data = new Map([['coffee', 20], ['food', 2]])
    renderQuick()
    const chips = screen.getAllByRole('button', { pressed: false }).map((b) => b.textContent)
    expect(chips.indexOf('Cafea')).toBeLessThan(chips.indexOf('Mâncare'))
  })

  it('tags a quick entry with the trip while travel mode is on (Track C, CI-C7)', async () => {
    travelState.travel = { tag: 'roma', currency: 'EUR', accountId: null, until: '2026-10-20' }
    create.mutateAsync.mockResolvedValueOnce('txn-9' as never)
    renderQuick()
    press('8')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(travelState.saveTags).toHaveBeenCalledWith({ transactionId: 'txn-9', before: [], after: ['roma'] }),
    )
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderQuick()
    await expectNoA11yViolations(container, 'money:quick-add')
  })
})
