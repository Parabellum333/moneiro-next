import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AccountView } from '@/features/finance/model'
import type { DebtDetailView } from '../model'
import type { DebtCardModel } from './DebtsView'

/**
 * Premium 1.0 Gate 10-b — the Debts tab as a pure view.
 *
 * The state worth the most here is the one the split created: a FAILED load.
 * The previous component checked only `isLoading` and then read
 * `accounts.data ?? []`, so a failed request rendered "No liability accounts"
 * — an assertion about a household's finances derived from a network error.
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const { DebtsView } = await import('./DebtsView')

const account = (over: Partial<AccountView> = {}): AccountView => ({
  id: 'acc-loan',
  name: 'Credit auto',
  type: 'loan',
  currency: 'RON',
  initial_balance: '-50000.0000',
  institution: null,
  include_in_net_worth: true,
  is_liability: true,
  available_for_spending: false,
  is_archived: false,
  balance: '-32000.0000',
  overdraft_limit: null,
  ...over,
})

const detail = (over: Partial<DebtDetailView> = {}) =>
  ({
    id: 'debt-1',
    household_id: 'hh',
    account_id: 'acc-loan',
    creditor: 'Banca',
    initial_principal: '50000.0000',
    apr: '7.25',
    min_payment: '900.0000',
    due_day: 15,
    statement_day: null,
    start_date: '2020-01-15',
    strategy: 'avalanche',
    is_archived: false,
    ...over,
  }) as unknown as DebtDetailView

const card = (over: Partial<DebtCardModel> = {}): DebtCardModel => ({
  account: account(),
  debt: detail(),
  owed: '32000.0000',
  payoff: {
    paysOff: true,
    months: 42,
    totalInterest: '5400.0000',
    reason: 'ok',
    assumptions: ['debts:debt.assumptionNotAdvice'],
  },
  ...over,
})

const base = {
  canWrite: true,
  isLoading: false,
  isError: false,
  language: 'en',
  onRetry: vi.fn(),
  onDetails: vi.fn(),
  onConfigure: vi.fn(),
  onArchive: vi.fn(),
  onPay: vi.fn(),
  onCharge: vi.fn(),
  // Gate 12-b — Advanced is the shape every pre-existing case described.
  showContractEditing: true,
  showCardCharge: true,
  renderHistory: (a: AccountView) => <div data-history-for={a.id}>history</div>,
}

function renderView(over: Record<string, unknown> = {}) {
  const props = { debts: [card()], ...base, ...over }
  return render(<DebtsView {...(props as Parameters<typeof DebtsView>[0])} />)
}

const state = () => document.querySelector('[data-debts-state]')?.getAttribute('data-debts-state')

describe('DebtsView — loading', () => {
  it('shows placeholders, never an empty state', () => {
    renderView({ isLoading: true, debts: [] })
    expect(state()).toBe('loading')
    expect(screen.queryByText('debts:debt.empty')).toBeNull()
  })
})

describe('DebtsView — a failed load', () => {
  it('says the debts could not be loaded, never "no liability accounts"', () => {
    renderView({ isError: true, debts: [] })
    expect(state()).toBe('error')
    expect(screen.getByText('debts:debt.loadError')).toBeInTheDocument()
    expect(screen.queryByText('debts:debt.empty')).toBeNull()
  })

  it('is an error even when the (unknown) list happens to be empty', () => {
    // Both branches receive `debts: []`. Only `isError` separates them, which
    // is the whole point: the list length cannot distinguish the two.
    renderView({ isError: true, debts: [] })
    expect(state()).toBe('error')
    renderView({ isError: false, debts: [] })
    expect(document.querySelectorAll('[data-debts-state="empty"]').length).toBe(1)
  })

  it('offers a retry', async () => {
    const onRetry = vi.fn()
    renderView({ isError: true, debts: [], onRetry })
    await userEvent.click(screen.getByRole('button', { name: 'debts:debtPay.historyRetry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('DebtsView — an empty household', () => {
  it('renders the empty state', () => {
    renderView({ debts: [] })
    expect(state()).toBe('empty')
    expect(screen.getByText('debts:debt.empty')).toBeInTheDocument()
  })
})

describe('DebtsView — the cards', () => {
  it('renders the owed amount from the container, formatted', () => {
    renderView()
    expect(document.querySelector('[data-debt-owed="acc-loan"]')?.textContent).toMatch(/32,000/)
  })

  it('renders one history slot per debt, addressed to that account', () => {
    renderView({
      debts: [
        card(),
        card({ account: account({ id: 'acc-card', name: 'Card', type: 'card' }), debt: detail({ id: 'debt-2', account_id: 'acc-card' }) }),
      ],
    })
    expect(document.querySelector('[data-history-for="acc-loan"]')).not.toBeNull()
    expect(document.querySelector('[data-history-for="acc-card"]')).not.toBeNull()
  })

  it('preserves the order the container supplied — it never re-sorts', () => {
    renderView({
      debts: [
        card({ account: account({ id: 'b', name: 'Second' }) }),
        card({ account: account({ id: 'a', name: 'First' }) }),
      ],
    })
    const names = [...document.querySelectorAll('[data-debt-card]')].map((el) =>
      el.getAttribute('data-debt-card'),
    )
    expect(names).toEqual(['b', 'a'])
  })

  it('offers a card its own actions, and a loan its own', async () => {
    const onPay = vi.fn()
    const onCharge = vi.fn()
    renderView({
      debts: [card({ account: account({ id: 'acc-card', type: 'card' }) })],
      onPay,
      onCharge,
    })
    await userEvent.click(screen.getByRole('button', { name: /debts:debt.pay/ }))
    expect(onPay).toHaveBeenCalledWith(expect.objectContaining({ id: 'acc-card' }), 'card')
    await userEvent.click(screen.getByRole('button', { name: /recordChargeShort/ }))
    expect(onCharge).toHaveBeenCalledTimes(1)
  })

  it('routes a loan payment as scheduled and an extra payment as extra', async () => {
    const onPay = vi.fn()
    renderView({ onPay })
    await userEvent.click(screen.getByRole('button', { name: /payScheduled/ }))
    expect(onPay).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'acc-loan' }), 'scheduled')
    await userEvent.click(screen.getByRole('button', { name: /payExtra/ }))
    expect(onPay).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'acc-loan' }), 'extra')
  })

  it('hides archive for a liability with no debt configured', () => {
    renderView({ debts: [card({ debt: null, payoff: null })] })
    expect(screen.queryByTestId('debt-archive-debt-1')).toBeNull()
    expect(screen.getByRole('button', { name: /debts:debt.configure/ })).toBeInTheDocument()
  })
})

describe('DebtsView — a viewer (F-11-7)', () => {
  const writeControls = [
    /debts:debt.configure/, /debts:debt.edit/, /debts:debt.archive/,
    /debts:debt.pay/, /debts:debtPay.payScheduled/, /debts:debtPay.payExtra/,
    /debts:debtPay.recordChargeShort/,
  ]

  it('sees no write control at all — they are absent, not disabled', () => {
    renderView({ canWrite: false })
    for (const name of writeControls) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
  })

  it('still sees the debt, its balance and the way to its details', () => {
    renderView({ canWrite: false })
    expect(document.querySelector('[data-debt-owed="acc-loan"]')?.textContent).toMatch(/32,000/)
    expect(
      screen.getByRole('button', { name: /debts:contract.detailsButton/ }),
    ).toBeInTheDocument()
  })

  it('marks the action row read-only, so a capture can prove it', () => {
    renderView({ canWrite: false })
    expect(
      document.querySelector('[data-debt-actions]')?.getAttribute('data-debt-actions'),
    ).toBe('read-only')
  })

  it('a writable member sees them all', () => {
    renderView({ canWrite: true })
    for (const name of writeControls.filter((r) => !/pay$|configure/.test(String(r)))) {
      // The card-only and loan-only controls differ; this fixture is a loan.
      if (/recordChargeShort|debts:debt.pay/.test(String(name))) continue
      expect(screen.queryByRole('button', { name })).not.toBeNull()
    }
    expect(
      document.querySelector('[data-debt-actions]')?.getAttribute('data-debt-actions'),
    ).toBe('write')
  })
})

describe('DebtsView — the payoff estimate', () => {
  it('warns rather than projecting when the payment does not cover interest', () => {
    renderView({
      debts: [
        card({
          payoff: {
            paysOff: false,
            months: null,
            totalInterest: '0.0000',
            reason: 'payment_below_interest',
            assumptions: [],
          },
        }),
      ],
    })
    expect(document.querySelector('[data-debt-payoff]')?.getAttribute('data-debt-payoff')).toBe(
      'payment_below_interest',
    )
    expect(screen.getByText('debts:debt.neverPaysOff')).toBeInTheDocument()
    expect(screen.queryByText('debts:debt.months')).toBeNull()
  })

  it('shows no estimate at all when there is no minimum payment', () => {
    renderView({ debts: [card({ payoff: null, debt: detail({ min_payment: null }) })] })
    expect(document.querySelector('[data-debt-payoff]')).toBeNull()
    expect(screen.getByText('debts:debt.needMinPayment')).toBeInTheDocument()
  })

  it('states the months and the interest when the plan really pays off', () => {
    renderView()
    expect(document.querySelector('[data-debt-payoff]')?.getAttribute('data-debt-payoff')).toBe('ok')
    expect(screen.getByText('42')).toBeInTheDocument()
  })
})
