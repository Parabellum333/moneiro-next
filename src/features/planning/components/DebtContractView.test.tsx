import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { AccountView } from '@/features/finance/model'
import type { DebtDetailView } from '../model'
import type { DebtPaymentTotals } from '../debtPaymentsPageService'
import type { ScheduleRow } from '../domain/amortizationEngine'
import type { ContractSchedule } from '../domain/contractSchedule'

/**
 * Premium 1.0 Gate 10-b — the debt contract page as a pure view.
 *
 * Three of these states could not previously be reached at all:
 *
 *  * a FAILED accounts query, which used to render as "not found";
 *  * PENDING totals, which used to be impossible because the totals were
 *    summed in the browser from a household-wide read;
 *  * FAILED totals, which must never render as "0.00 paid".
 *
 * The mixed-currency branch is the fourth: a debt paid in two currencies has no
 * single total, and the page has to say that instead of adding lei to euros.
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k),
    i18n: { language: 'en' },
  }),
}))

const { DebtContractView } = await import('./DebtContractView')

const account = (over: Partial<AccountView> = {}): AccountView => ({
  id: 'acc-loan',
  name: 'Credit auto',
  type: 'loan',
  currency: 'RON',
  initial_balance: '-50000.0000',
  institution: 'Banca Transilvania',
  include_in_net_worth: true,
  is_liability: true,
  available_for_spending: false,
  is_archived: false,
  balance: '-32000.0000',
  overdraft_limit: null,
  ...over,
})

const detail = (over: Record<string, unknown> = {}) =>
  ({
    id: 'debt-1',
    account_id: 'acc-loan',
    apr: '7.25',
    min_payment: '900.0000',
    initial_principal: '50000.0000',
    interest_rate_type: 'fixed',
    contract_status: 'complete',
    next_payment_date: '2026-09-15',
    is_archived: false,
    ...over,
  }) as unknown as DebtDetailView

const totals = (over: Partial<DebtPaymentTotals> = {}): DebtPaymentTotals => ({
  principalPaid: '18000.0000',
  interestPaid: '2400.0000',
  feePaid: '120.0000',
  totalPaid: '20520.0000',
  sourceCurrency: 'RON',
  sourceCurrencyCount: 1,
  principalPaidDebt: '18000.0000',
  debtCurrency: 'RON',
  scheduledFulfilledCount: 20,
  paymentCount: 20,
  archivedCount: 0,
  ...over,
})

const rows = (count: number): ScheduleRow[] =>
  Array.from({ length: count }, (_, i) => ({
    number: i + 1,
    date: '2026-01-15',
    openingBalance: '100.0000',
    principal: '10.0000',
    interest: '1.0000',
    fee: '0.0000',
    totalPayment: '11.0000',
    closingBalance: '90.0000',
    status: 'projected',
  })) as ScheduleRow[]

/** The full `ContractSchedule` shape — the view only reads `rows`, but the
 *  fixture matches the real type so a change to it is caught here. */
const sched = (r: ScheduleRow[]): ContractSchedule => ({
  ok: true,
  result: {
    rows: r,
    contractualPayment: '11.0000',
    totalPrincipal: '50.0000',
    totalInterest: '5.0000',
    totalFees: '0.0000',
    totalRepaid: '55.0000',
    payoffDate: r.length > 0 ? '2026-01-15' : null,
    installmentsRemaining: r.length,
    paymentBelowInterest: false,
  },
})

const base = {
  account: account(),
  debt: detail(),
  language: 'en',
  isLoading: false,
  isError: false,
  owed: '32000.0000',
  progressPct: 36,
  totals: totals(),
  totalsLoading: false,
  contractual: sched(rows(5)),
  current: sched(rows(5)),
  onEditContract: vi.fn(),
  canWrite: true,
  history: <div data-slot="history" />,
  cardSimulator: <div data-slot="card-sim" />,
  prepaymentSimulator: <div data-slot="prepay" />,
  rateHistory: <div data-slot="rates" />,
}

function renderView(over: Record<string, unknown> = {}) {
  const props = { ...base, ...over }
  return render(
    <MemoryRouter>
      <DebtContractView {...(props as Parameters<typeof DebtContractView>[0])} />
    </MemoryRouter>,
  )
}

const state = () =>
  document.querySelector('[data-contract-state]')?.getAttribute('data-contract-state')
const totalsState = () =>
  document.querySelector('[data-contract-totals]')?.getAttribute('data-contract-totals')
/** The CONTRACTUAL schedule only. The estimated one below it does not depend
 *  on the totals, so it is deliberately excluded from these assertions. */
const plannedSchedule = () =>
  document.querySelector('[data-contract-section="planned"] [data-amortization-rows]')

describe('DebtContractView — the load', () => {
  it('shows placeholders while loading', () => {
    renderView({ isLoading: true, account: null })
    expect(state()).toBe('loading')
  })

  it('distinguishes a FAILED request from a missing account', () => {
    renderView({ isError: true, account: null })
    expect(state()).toBe('error')
    expect(screen.getByText('debts:contract.notFoundOrFailed')).toBeInTheDocument()
    expect(screen.queryByText('money:detail.notFound')).toBeNull()
  })

  it('says not-found only when the load really succeeded and found nothing', () => {
    renderView({ isError: false, account: null })
    expect(state()).toBe('not-found')
    expect(screen.getByText('money:detail.notFound')).toBeInTheDocument()
  })

  it('keeps the way back in both failure states', () => {
    renderView({ isError: true, account: null })
    expect(screen.getByRole('link', { name: 'debts:contract.backToDebts' })).toHaveAttribute(
      'href',
      '/app/plans?tab=debts',
    )
  })
})

describe('DebtContractView — actually paid', () => {
  it('shows the four totals from the database', () => {
    renderView()
    expect(totalsState()).toBe('ready')
    expect(screen.getByText(/18,000/)).toBeInTheDocument()
    expect(screen.getByText(/20,520/)).toBeInTheDocument()
  })

  it('shows a placeholder while the totals are pending — never zeros', () => {
    renderView({ totalsLoading: true, totals: null })
    expect(totalsState()).toBe('loading')
    expect(document.querySelector('[data-testid="contract-totals"]')).toBeNull()
  })

  it('says the totals failed rather than reporting nothing paid', () => {
    renderView({ totalsLoading: false, totals: null })
    expect(totalsState()).toBe('error')
    expect(screen.getAllByText('debts:contract.totalsError').length).toBeGreaterThan(0)
    expect(document.querySelector('[data-testid="contract-totals"]')).toBeNull()
  })

  it('refuses to state a single total across two currencies', () => {
    renderView({ totals: totals({ sourceCurrency: null, sourceCurrencyCount: 2, principalPaidDebt: '18000.0000' }) })
    expect(totalsState()).toBe('mixed-currency')
    expect(screen.getByText(/mixedCurrencies/)).toBeInTheDocument()
    // The source-side total is NOT rendered; the debt-side principal is.
    expect(screen.queryByText(/20,520/)).toBeNull()
    expect(screen.getByText(/18,000/)).toBeInTheDocument()
  })

  it('names the currency count in the mixed-currency message', () => {
    renderView({ totals: totals({ sourceCurrency: null, sourceCurrencyCount: 3 }) })
    expect(screen.getByText(/"count":3/)).toBeInTheDocument()
  })

  it('always renders the history slot beneath the totals', () => {
    renderView({ totals: null, totalsLoading: false })
    expect(document.querySelector('[data-slot="history"]')).not.toBeNull()
  })
})

describe('DebtContractView — the schedule depends on the totals', () => {
  it('does not calculate from a partial rate page and lets Simple mode load the rest', async () => {
    const onLoadRates = vi.fn()
    renderView({ ratesPending: true, onLoadRates, contractual: null, current: null, rateHistory: null })

    expect(plannedSchedule()).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'debts:debtPay.loadMore' }))
    expect(onLoadRates).toHaveBeenCalledTimes(1)
  })

  it('reports a failed rate read and retries it without inventing a schedule', async () => {
    const onRetryRates = vi.fn()
    renderView({ ratesError: true, onRetryRates, contractual: null, current: null })

    expect(plannedSchedule()).toBeNull()
    expect(screen.getAllByText('common:loadError')).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'common:retry' }))
    expect(onRetryRates).toHaveBeenCalledTimes(1)
  })

  it('does not render the CONTRACTUAL schedule while the paid count is unknown', () => {
    renderView({ totalsLoading: true, totals: null })
    expect(plannedSchedule()).toBeNull()
  })

  it('does not render the CONTRACTUAL schedule when the totals failed', () => {
    renderView({ totalsLoading: false, totals: null })
    expect(plannedSchedule()).toBeNull()
  })

  it('still renders the ESTIMATED schedule, which does not need the paid count', () => {
    // Forward from today's balance: a reader who cannot see what they have
    // paid can still see what is coming.
    renderView({ totalsLoading: false, totals: null })
    expect(
      document.querySelector('[data-contract-section="estimated"] [data-amortization-rows]'),
    ).not.toBeNull()
  })

  it('renders both once the count is known', () => {
    renderView()
    expect(document.querySelectorAll('[data-amortization-rows]').length).toBe(2)
    expect(plannedSchedule()).not.toBeNull()
  })

  it('explains what the contract is missing rather than showing a blank plan', () => {
    renderView({ contractual: { ok: false as const, missing: ['term', 'firstPaymentDate'] } })
    expect(screen.getByText('debts:contract.field_term')).toBeInTheDocument()
    expect(screen.getByText('debts:contract.field_firstPaymentDate')).toBeInTheDocument()
  })

  it('says the debt is already paid when the current schedule is empty', () => {
    renderView({ current: sched([]) })
    expect(screen.getByText('debts:debt.alreadyPaid')).toBeInTheDocument()
  })
})

describe('DebtContractView — cards and loans differ', () => {
  it('shows the card simulator and no amortization for a card', () => {
    renderView({ account: account({ type: 'card' }) })
    expect(document.querySelector('[data-slot="card-sim"]')).not.toBeNull()
    expect(document.querySelector('[data-amortization-rows]')).toBeNull()
    expect(document.querySelector('[data-slot="prepay"]')).toBeNull()
  })

  it('shows the prepayment simulator and no card simulator for a loan', () => {
    renderView()
    expect(document.querySelector('[data-slot="prepay"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="card-sim"]')).toBeNull()
  })
})

describe('DebtContractView — a viewer (F-11-7)', () => {
  it('sees no contract edit action', () => {
    renderView({ canWrite: false })
    expect(screen.queryByText('debts:contract.editContract')).toBeNull()
    expect(screen.queryByText('debts:contract.addContract')).toBeNull()
  })

  it('still sees the balance, the totals and the history', () => {
    renderView({ canWrite: false })
    expect(document.querySelector('[data-contract-owed]')).not.toBeNull()
    expect(document.querySelector('[data-testid="contract-totals"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="history"]')).not.toBeNull()
  })

  it('a writable member sees the edit action', () => {
    renderView({ canWrite: true })
    expect(screen.getByText('debts:contract.editContract')).toBeInTheDocument()
  })
})

describe('DebtContractView — the header card', () => {
  it('never renders the due date as a stored ISO day', () => {
    renderView()
    const header = document.querySelector('[data-contract-owed]')?.closest('div')
    expect(header?.textContent ?? '').not.toMatch(/2026-09-15/)
    expect(screen.getByText(/Sep 15, 2026/)).toBeInTheDocument()
  })

  it('exposes the progress bar to assistive technology', () => {
    renderView()
    const bar = screen.getByRole('progressbar')
    expect(bar).toHaveAttribute('aria-valuenow', '36')
    expect(bar).toHaveAttribute('aria-valuemin', '0')
    expect(bar).toHaveAttribute('aria-valuemax', '100')
  })

  it('clamps a progress figure that overshoots rather than overflowing the bar', () => {
    renderView({ progressPct: 140 })
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
  })

  it('omits the bar entirely when progress is unknowable', () => {
    renderView({ progressPct: null })
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('warns that a variable rate is an assumption', () => {
    renderView({ debt: detail({ interest_rate_type: 'variable' }) })
    expect(screen.getByText('debts:contract.variableWarning')).toBeInTheDocument()
  })
})
