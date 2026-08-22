import type { AccountView } from '@/features/finance/model'
import type { DebtDetailView, DebtPaymentView, DebtRatePeriodView } from '@/features/planning/model'
import type { DebtCardModel } from '@/features/planning/components/DebtsView'
import type { DebtPaymentHistoryProps } from '@/features/planning/components/DebtPaymentHistory'
import type { DebtPaymentTotals } from '@/features/planning/debtPaymentsPageService'
import type { ContractSchedule } from '@/features/planning/domain/contractSchedule'
import { estimatePayoff } from '@/features/planning/debtPayoff'
import { generateSchedule } from '@/features/planning/domain/amortizationEngine'
import { DEBT_PAYMENTS_PAGE_LIMIT } from '@/features/planning/debtPagination'

/**
 * Premium 1.0 Gate 10-b — static fixtures for the Debt Contracts preview.
 *
 * Dev-only, and only ever imported by the `/dev/app-shell/:context?` harness,
 * which is itself gated behind `import.meta.env.DEV || VITE_E2E` — so none of
 * this reaches a production bundle.
 *
 * These are FIXTURES, not a second implementation. They supply the rows a page
 * would have returned and the flags the hooks would have derived; the REAL
 * `DebtsView`, `DebtContractView`, `DebtPaymentHistory` and
 * `AmortizationSchedule` render every state from them.
 *
 * Two figures are deliberately NOT hand-written: the payoff estimate comes from
 * the real `estimatePayoff()`, and every schedule from the real
 * `generateSchedule()`. A preview must not be able to show a number the
 * product could not produce.
 *
 * The totals are hand-written, because in production they come from
 * `summarize_debt_payments` — the database, over the whole history. Deriving
 * them here by summing the fixture's loaded page would recreate exactly the
 * defect Phase A removed (finding F-10-2).
 */

/* ------------------------------------------------------------------ scenarios */

export const DEBT_SCENARIOS = [
  // The Debts tab.
  'debts-mixed',
  'debts-loading',
  'debts-error',
  'debts-empty',
  'debts-unconfigured',
  'debts-no-min-payment',
  'debts-below-interest',
  'debts-paid-off',
  'debts-history-more',
  'debts-history-end',
  'debts-history-empty',
  'debts-history-loading',
  'debts-history-error',
  'debts-history-next-error',
  'debts-history-reversed',
  'debts-long-names',
  'debts-many',
  // Gate 11-b — the other half of the lifecycle, and the viewer.
  'debts-viewer',
  'debts-reverse-pending',
  'debts-reverse-error-order',
  'debts-reversed-shown',
  'debts-restore-pending',
  'debts-restore-success',
  'debts-restore-error-order',
  'debts-restore-error-overpay',
  'debts-restore-error-reconciled',
  'debts-all-reversed',
  // Gate 12-b — the display mode over the same data.
  'debts-simple',
  'debts-simple-viewer',
  'debts-simple-strategy',
  // The debt contract page.
  'debt-contract-loan',
  'debt-contract-card',
  'debt-contract-loading',
  'debt-contract-error',
  'debt-contract-not-found',
  'debt-contract-totals-loading',
  'debt-contract-totals-error',
  'debt-contract-mixed-currency',
  'debt-contract-missing-terms',
  'debt-contract-long-schedule',
  'debt-contract-variable',
  'debt-contract-paid-off',
  'debt-contract-viewer',
  'debt-contract-reversed',
] as const

export type DebtScenario = (typeof DEBT_SCENARIOS)[number]

export function isDebtScenario(value: string | undefined): value is DebtScenario {
  return (DEBT_SCENARIOS as readonly string[]).includes(value ?? '')
}

export function isDebtsTabScenario(value: DebtScenario): boolean {
  return value.startsWith('debts-')
}

export const DEBT_SCENARIO_LABEL: Record<DebtScenario, string> = {
  'debts-mixed': 'Debts: a card and a loan',
  'debts-loading': 'Debts: loading',
  'debts-error': 'Debts: the load failed',
  'debts-empty': 'Debts: no liabilities',
  'debts-unconfigured': 'Debts: liability with no contract',
  'debts-no-min-payment': 'Debts: no minimum payment',
  'debts-below-interest': 'Debts: payment below interest',
  'debts-paid-off': 'Debts: nothing owed',
  'debts-history-more': 'Debts: history page 1 of many',
  'debts-history-end': 'Debts: whole history loaded',
  'debts-history-empty': 'Debts: never paid',
  'debts-history-loading': 'Debts: history loading',
  'debts-history-error': 'Debts: history first page failed',
  'debts-history-next-error': 'Debts: history next page failed',
  'debts-history-reversed': 'Debts: reversed payments noted',
  'debts-long-names': 'Debts: long names and amounts',
  'debts-many': 'Debts: five debts at once',
  'debts-viewer': 'Debts: a VIEWER sees no write controls',
  'debts-reverse-pending': 'Debts: reverse in flight',
  'debts-reverse-error-order': 'Debts: reverse refused — wrong order',
  'debts-reversed-shown': 'Debts: reversed payments shown',
  'debts-restore-pending': 'Debts: restore in flight',
  'debts-restore-success': 'Debts: restored, and where it went',
  'debts-restore-error-order': 'Debts: restore refused — wrong order',
  'debts-restore-error-overpay': 'Debts: restore refused — would overpay',
  'debts-restore-error-reconciled': 'Debts: refused — reconciled',
  'debts-all-reversed': 'Debts: every payment reversed',
  'debts-simple': 'Debts: SIMPLE mode',
  'debts-simple-viewer': 'Debts: SIMPLE mode, viewer',
  'debts-simple-strategy': 'Debts: SIMPLE mode, strategy configured in Advanced',
  'debt-contract-loan': 'Contract: a loan, in full',
  'debt-contract-card': 'Contract: a credit card',
  'debt-contract-loading': 'Contract: loading',
  'debt-contract-error': 'Contract: the load failed',
  'debt-contract-not-found': 'Contract: no such account',
  'debt-contract-totals-loading': 'Contract: totals pending',
  'debt-contract-totals-error': 'Contract: totals failed',
  'debt-contract-mixed-currency': 'Contract: paid in two currencies',
  'debt-contract-missing-terms': 'Contract: terms missing',
  'debt-contract-long-schedule': 'Contract: 360 instalments',
  'debt-contract-variable': 'Contract: variable rate',
  'debt-contract-paid-off': 'Contract: fully repaid',
  'debt-contract-viewer': 'Contract: a VIEWER sees no write controls',
  'debt-contract-reversed': 'Contract: a reversed payment in the history',
}

/* ------------------------------------------------------------------- builders */

function account(over: Partial<AccountView> & Pick<AccountView, 'id' | 'name'>): AccountView {
  return {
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
  }
}

function detail(over: Partial<DebtDetailView> & Pick<DebtDetailView, 'id' | 'account_id'>): DebtDetailView {
  return {
    household_id: 'hh-fixture',
    product_kind: 'auto',
    creditor: 'Banca Transilvania',
    initial_principal: '50000.0000',
    apr: '7.25',
    interest_rate_type: 'fixed',
    min_payment: '900.0000',
    min_payment_mode: 'fixed',
    min_payment_percent: null,
    min_payment_floor: null,
    due_day: 15,
    statement_day: null,
    start_date: '2022-01-15',
    strategy: 'avalanche',
    term_months: 60,
    maturity_date: '2027-01-15',
    scheduled_payment: '900.0000',
    payment_frequency: 'monthly',
    next_payment_date: '2026-09-15',
    rate_reset_date: null,
    credit_limit: null,
    annual_fee: null,
    grace_period_days: null,
    promo_apr: null,
    promo_end_date: null,
    allows_extra_payment: true,
    last_payment_date: '2026-08-15',
    interest_basis: 'actual_365',
    first_payment_date: '2022-02-15',
    original_term_installments: 60,
    remaining_installments: 18,
    amortization_method: 'annuity',
    interest_calculation_method: 'nominal_periodic',
    interest_only_installments: null,
    balloon_amount: null,
    periodic_fee: null,
    prepayment_penalty_type: 'none',
    prepayment_penalty_value: null,
    contract_status: 'complete',
    is_archived: false,
    ...over,
  }
}

/** A 4-decimal money string from integer minor units — never float maths. */
function dec4(minor: number): string {
  const sign = minor < 0 ? '-' : ''
  const abs = Math.abs(minor)
  return `${sign}${Math.floor(abs / 10000)}.${String(abs % 10000).padStart(4, '0')}`
}

/**
 * One payment, at position `n` in one debt's history.
 *
 * The id is namespaced by the DEBT ACCOUNT: two debts rendered on the same
 * screen must not share a payment id, or the page cannot be checked for
 * duplicates at all. (It could, and did — five debts sharing one counter is
 * how the first capture run found this.)
 *
 * Date and amount both vary with `n`. A page of twenty identical rows tells an
 * owner nothing, and hides whether the list is rendering twenty payments or one
 * payment twenty times.
 */
function paymentAt(
  n: number,
  accountId: string,
  over: Partial<DebtPaymentView> = {},
): DebtPaymentView {
  const day = String(Math.max(1, 21 - ((n - 1) % 20))).padStart(2, '0')
  const principalMinor = 7124500 + n * 10000
  const interestMinor = 1785500 - n * 10000
  const feeMinor = 90000
  return {
    id: `pay-${accountId}-${String(n).padStart(4, '0')}`,
    debt_account_id: accountId,
    source_account_id: 'acc-cash',
    payment_kind: n % 5 === 0 ? 'extra' : 'scheduled',
    payment_date: `2026-08-${day}`,
    source_currency: 'RON',
    total_source_amount: dec4(principalMinor + interestMinor + feeMinor),
    principal_source_amount: dec4(principalMinor),
    interest_source_amount: dec4(interestMinor),
    fee_source_amount: dec4(feeMinor),
    debt_currency: 'RON',
    principal_debt_amount: dec4(principalMinor),
    transfer_exchange_rate: '1.00000000',
    fulfills_scheduled_payment: n % 5 !== 0,
    notes: null,
    is_archived: false,
    created_at: `2026-08-${day}T09:${String(n % 60).padStart(2, '0')}:00.000Z`,
    ...over,
  }
}

function payments(count: number, over: Partial<DebtPaymentView> = {}): DebtPaymentView[] {
  const accountId = over.debt_account_id ?? 'acc-loan'
  return Array.from({ length: count }, (_, i) => paymentAt(i + 1, accountId, over))
}

function totals(over: Partial<DebtPaymentTotals> = {}): DebtPaymentTotals {
  return {
    principalPaid: '25648.2000',
    interestPaid: '6427.8000',
    feePaid: '324.0000',
    totalPaid: '32400.0000',
    sourceCurrency: 'RON',
    sourceCurrencyCount: 1,
    principalPaidDebt: '25648.2000',
    debtCurrency: 'RON',
    scheduledFulfilledCount: 36,
    paymentCount: 36,
    archivedCount: 0,
    ...over,
  }
}

/** The default, fully-loaded history state — overridden per scenario. */
function history(over: Partial<DebtPaymentHistoryProps> = {}): DebtPaymentHistoryProps {
  return {
    payments: payments(3),
    currency: 'RON',
    isLoading: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    isNextPageError: false,
    onLoadMore: () => {},
    onRetry: () => {},
    onReverse: () => {},
    onRestore: () => {},
    canWrite: true,
    includeArchived: false,
    onIncludeArchivedChange: () => {},
    reversingId: null,
    restoringId: null,
    mutationError: null,
    mutationNotice: null,
    reversedCount: 0,
    ...over,
  }
}

/**
 * A real amortization schedule, from the real engine.
 *
 * Wrapped in `ContractSchedule` exactly as `contractualSchedule()` would.
 */
function schedule(
  installments: number,
  paidInstallments = 0,
  principal = '50000.0000',
  annualRate = '7.25',
): ContractSchedule {
  return {
    ok: true,
    result: generateSchedule({
      principal,
      ratePeriods: [{ effectiveFrom: '2022-01-15', annualRate }],
      method: 'annuity',
      frequency: 'monthly',
      installments,
      startDate: '2022-01-15',
      firstPaymentDate: '2022-02-15',
      calcMethod: 'nominal_periodic',
      dayCountBasis: 'actual_365',
      balloonAmount: null,
      interestOnlyInstallments: 0,
      periodicFee: null,
      currencyDecimals: 2,
      paidInstallments,
    }),
  }
}

/** A schedule with nothing left in it — what a fully repaid debt produces. */
const NOTHING_LEFT: ContractSchedule = {
  ok: true,
  result: {
    rows: [],
    contractualPayment: '0.0000',
    totalPrincipal: '0.0000',
    totalInterest: '0.0000',
    totalFees: '0.0000',
    totalRepaid: '0.0000',
    payoffDate: null,
    installmentsRemaining: 0,
    paymentBelowInterest: false,
  },
}

const RATE_PERIODS: DebtRatePeriodView[] = [
  { id: 'rp-1', debt_detail_id: 'debt-loan', effective_from: '2022-01-15', annual_rate: '6.10', source: 'contract', note: null },
  { id: 'rp-2', debt_detail_id: 'debt-loan', effective_from: '2024-04-01', annual_rate: '7.25', source: 'lender_notice', note: null },
]

/* --------------------------------------------------------------- the fixtures */

const CARD = account({
  id: 'acc-card',
  name: 'Card de credit',
  type: 'card',
  currency: 'RON',
  balance: '-4280.5000',
  initial_balance: '0.0000',
  institution: 'ING',
})
const LOAN = account({ id: 'acc-loan', name: 'Credit auto' })
const CARD_DETAIL = detail({
  id: 'debt-card',
  account_id: 'acc-card',
  product_kind: 'card',
  apr: '21.90',
  min_payment: '250.0000',
  initial_principal: null,
  term_months: null,
  original_term_installments: null,
  credit_limit: '10000.0000',
  next_payment_date: '2026-09-05',
  contract_status: 'incomplete',
})
const LOAN_DETAIL = detail({ id: 'debt-loan', account_id: 'acc-loan' })

function card(acc: AccountView, dbt: DebtDetailView | null, owed: string): DebtCardModel {
  return {
    account: acc,
    debt: dbt,
    owed,
    // The REAL estimator — a preview must not show a number the product
    // could not produce.
    payoff:
      dbt && dbt.min_payment
        ? estimatePayoff({ owed, apr: dbt.apr, monthlyPayment: dbt.min_payment })
        : null,
  }
}

/** A reversed payment, as `list_debt_payments_page` returns one. */
function reversedPayment(n: number, accountId = 'acc-loan'): DebtPaymentView {
  return { ...paymentAt(n, accountId), is_archived: true }
}

export interface DebtsTabFixture {
  kind: 'debts'
  note: string
  debts: DebtCardModel[]
  /** Gate 11-b — false renders the surface exactly as a viewer sees it. */
  canWrite: boolean
  /** Gate 12-b — § 6 Advanced-only debt tooling. Advanced unless a scenario says otherwise. */
  showContractEditing?: boolean
  showCardCharge?: boolean
  isLoading: boolean
  isError: boolean
  /** Per-account history props; anything absent falls back to the default. */
  historyByAccount: Record<string, DebtPaymentHistoryProps>
}

export interface DebtContractFixture {
  kind: 'contract'
  note: string
  canWrite: boolean
  account: AccountView | null
  debt: DebtDetailView | null
  isLoading: boolean
  isError: boolean
  owed: string
  progressPct: number | null
  totals: DebtPaymentTotals | null
  totalsLoading: boolean
  contractual: ContractSchedule | null
  current: ContractSchedule | null
  history: DebtPaymentHistoryProps
  ratePeriods: DebtRatePeriodView[]
}

export type DebtFixture = DebtsTabFixture | DebtContractFixture

const DEFAULT_TABS: Pick<DebtsTabFixture, 'kind' | 'isLoading' | 'isError' | 'canWrite'> = {
  kind: 'debts',
  canWrite: true,
  isLoading: false,
  isError: false,
}

const DEFAULT_CONTRACT: Pick<
  DebtContractFixture, 'kind' | 'isLoading' | 'isError' | 'totalsLoading' | 'canWrite'
> = {
  kind: 'contract',
  canWrite: true,
  isLoading: false,
  isError: false,
  totalsLoading: false,
}

export function debtFixtureFor(scenario: DebtScenario): DebtFixture {
  switch (scenario) {
    /* ------------------------------------------------------- the Debts tab */
    case 'debts-mixed':
      return {
        ...DEFAULT_TABS,
        note: 'A card and a loan, each with its own bounded history query.',
        debts: [card(CARD, CARD_DETAIL, '4280.5000'), card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-card': history({ currency: 'RON', payments: payments(2, { debt_account_id: 'acc-card', payment_kind: 'card_payment' }) }),
          'acc-loan': history({ payments: payments(3) }),
        },
      }

    case 'debts-loading':
      return { ...DEFAULT_TABS, isLoading: true, note: 'The accounts or debts query is still in flight.', debts: [], historyByAccount: {} }

    case 'debts-error':
      return { ...DEFAULT_TABS, isError: true, note: 'The load FAILED. This is not an empty household.', debts: [], historyByAccount: {} }

    case 'debts-empty':
      return { ...DEFAULT_TABS, note: 'No liability accounts at all.', debts: [], historyByAccount: {} }

    case 'debts-unconfigured':
      return {
        ...DEFAULT_TABS,
        note: 'A liability account with no debt contract configured yet.',
        debts: [card(LOAN, null, '32000.0000')],
        historyByAccount: { 'acc-loan': history({ payments: [] }) },
      }

    case 'debts-no-min-payment':
      return {
        ...DEFAULT_TABS,
        note: 'A configured debt with no minimum payment — no estimate is offered.',
        debts: [card(LOAN, detail({ id: 'debt-loan', account_id: 'acc-loan', min_payment: null }), '32000.0000')],
        historyByAccount: {},
      }

    case 'debts-below-interest':
      return {
        ...DEFAULT_TABS,
        note: 'The minimum payment does not cover the interest — a warning, never a projection.',
        debts: [card(LOAN, detail({ id: 'debt-loan', account_id: 'acc-loan', apr: '39.00', min_payment: '50.0000' }), '32000.0000')],
        historyByAccount: {},
      }

    case 'debts-paid-off':
      return {
        ...DEFAULT_TABS,
        note: 'The balance is zero — nothing is owed on this account.',
        debts: [card(account({ id: 'acc-loan', name: 'Credit auto', balance: '0.0000' }), LOAN_DETAIL, '0.0000')],
        historyByAccount: { 'acc-loan': history({ payments: payments(2) }) },
      }

    case 'debts-history-more':
      return {
        ...DEFAULT_TABS,
        note: `A full page of ${DEBT_PAYMENTS_PAGE_LIMIT} with more behind it — Load more is offered.`,
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-loan': history({ payments: payments(DEBT_PAYMENTS_PAGE_LIMIT), hasNextPage: true }),
        },
      }

    case 'debts-history-end':
      return {
        ...DEFAULT_TABS,
        note: 'The whole history is loaded — no Load more, and the count is plain.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: { 'acc-loan': history({ payments: payments(7) }) },
      }

    case 'debts-history-empty':
      return {
        ...DEFAULT_TABS,
        note: 'A configured debt that has never been paid.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: { 'acc-loan': history({ payments: [] }) },
      }

    case 'debts-history-loading':
      return {
        ...DEFAULT_TABS,
        note: 'The history query is in flight — a placeholder, not an empty state.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: { 'acc-loan': history({ payments: [], isLoading: true }) },
      }

    case 'debts-history-error':
      return {
        ...DEFAULT_TABS,
        note: 'The FIRST page failed — never "no payments recorded".',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: { 'acc-loan': history({ payments: [], isError: true }) },
      }

    case 'debts-history-next-error':
      return {
        ...DEFAULT_TABS,
        note: 'The NEXT page failed. What is on screen stays, and stays correct.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-loan': history({ payments: payments(DEBT_PAYMENTS_PAGE_LIMIT), hasNextPage: false, isNextPageError: true }),
        },
      }

    case 'debts-history-reversed':
      return {
        ...DEFAULT_TABS,
        note: 'Two payments were reversed: counted, not listed, not in any total.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: { 'acc-loan': history({ payments: payments(4), reversedCount: 2 }) },
      }

    case 'debts-long-names':
      return {
        ...DEFAULT_TABS,
        note: 'The longest realistic account name and the largest realistic amounts.',
        debts: [
          card(
            account({
              id: 'acc-loan',
              name: 'Credit ipotecar Prima Casă cu dobândă variabilă — Sucursala Cluj-Napoca Centru',
              balance: '-987654.3200',
              institution: 'Banca Comercială Română — Sucursala Cluj-Napoca Centru',
            }),
            detail({ id: 'debt-loan', account_id: 'acc-loan', initial_principal: '1200000.0000', min_payment: '6400.0000' }),
            '987654.3200',
          ),
        ],
        historyByAccount: {
          'acc-loan': history({
            payments: payments(3, { total_source_amount: '6400.0000', principal_source_amount: '3100.5500', interest_source_amount: '3249.4500', fee_source_amount: '50.0000' }),
          }),
        },
      }

    case 'debts-many':
      return {
        ...DEFAULT_TABS,
        note: 'Five debts, each with its own bounded query — no household-wide read.',
        debts: [
          card(CARD, CARD_DETAIL, '4280.5000'),
          card(LOAN, LOAN_DETAIL, '32000.0000'),
          card(account({ id: 'acc-loan-2', name: 'Credit nevoi personale', balance: '-11500.0000' }), detail({ id: 'debt-loan-2', account_id: 'acc-loan-2', apr: '11.40', min_payment: '480.0000' }), '11500.0000'),
          card(account({ id: 'acc-card-2', name: 'Card revolving', type: 'card', balance: '-1875.2500' }), detail({ id: 'debt-card-2', account_id: 'acc-card-2', apr: '24.00', min_payment: '150.0000' }), '1875.2500'),
          card(account({ id: 'acc-loan-3', name: 'Credit ipotecar', balance: '-240000.0000' }), detail({ id: 'debt-loan-3', account_id: 'acc-loan-3', apr: '5.90', min_payment: '2100.0000' }), '240000.0000'),
        ],
        historyByAccount: {
          'acc-loan': history({ payments: payments(DEBT_PAYMENTS_PAGE_LIMIT), hasNextPage: true }),
          'acc-card': history({ payments: payments(2, { debt_account_id: 'acc-card', payment_kind: 'card_payment' }) }),
        },
      }


    case 'debts-viewer':
      return {
        ...DEFAULT_TABS,
        canWrite: false,
        note: 'A viewer: every write control is absent, not disabled (F-11-7).',
        debts: [card(CARD, CARD_DETAIL, '4280.5000'), card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-card': history({ canWrite: false, payments: payments(2, { debt_account_id: 'acc-card', payment_kind: 'card_payment' }) }),
          'acc-loan': history({ canWrite: false, payments: payments(3), reversedCount: 1 }),
        },
      }

    // ---- Gate 12-b ------------------------------------------------------
    // The SAME debts as `debts-mixed`, in Simple. What changes is which
    // CONTROLS are offered; every figure, badge and due date is identical,
    // which is what makes the pair a usable side-by-side proof.
    case 'debts-simple':
      return {
        ...DEFAULT_TABS,
        showContractEditing: false,
        showCardCharge: false,
        note: 'Simple: contract editing and card-charge recording are not offered. The debts, balances, APR and payment controls are unchanged.',
        debts: [card(CARD, CARD_DETAIL, '4280.5000'), card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-card': history({ payments: payments(2, { debt_account_id: 'acc-card', payment_kind: 'card_payment' }) }),
          'acc-loan': history({ payments: payments(3) }),
        },
      }

    case 'debts-simple-viewer':
      return {
        ...DEFAULT_TABS,
        canWrite: false,
        showContractEditing: false,
        showCardCharge: false,
        note: 'Simple AND a viewer: the two axes compose — neither one can reveal what the other hides.',
        debts: [card(CARD, CARD_DETAIL, '4280.5000'), card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-card': history({ canWrite: false, payments: payments(2, { debt_account_id: 'acc-card', payment_kind: 'card_payment' }) }),
          'acc-loan': history({ canWrite: false, payments: payments(3) }),
        },
      }

    case 'debts-simple-strategy':
      return {
        ...DEFAULT_TABS,
        showContractEditing: false,
        showCardCharge: false,
        note: 'A payoff strategy configured in Advanced still APPLIES in Simple, so it is still stated. Hiding the control while hiding the fact would leave the reader unable to explain their own ordering.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: { 'acc-loan': history({ payments: payments(3) }) },
      }

    case 'debts-reverse-pending':
      return {
        ...DEFAULT_TABS,
        note: 'A reversal is in flight — only that row shows progress.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-loan': history({ payments: payments(4), reversingId: 'pay-acc-loan-0002' }),
        },
      }

    case 'debts-reverse-error-order':
      return {
        ...DEFAULT_TABS,
        note: 'The database refused: reverse the later payments first. Before this gate the click did nothing and said nothing (F-11-2).',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-loan': history({
            payments: payments(4),
            mutationError:
              'Reverse the payments made after this one first — the schedule is rebuilt in order.',
          }),
        },
      }

    case 'debts-reversed-shown':
      return {
        ...DEFAULT_TABS,
        note: 'Show reversed payments is ON: reversed rows are muted, struck through and badged, with Restore.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-loan': history({
            includeArchived: true,
            reversedCount: 2,
            payments: [
              reversedPayment(1),
              paymentAt(2, 'acc-loan'),
              reversedPayment(3),
              paymentAt(4, 'acc-loan'),
              paymentAt(5, 'acc-loan'),
            ],
          }),
        },
      }

    case 'debts-restore-pending':
      return {
        ...DEFAULT_TABS,
        note: 'A restore is in flight.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-loan': history({
            includeArchived: true,
            reversedCount: 1,
            payments: [reversedPayment(1), paymentAt(2, 'acc-loan'), paymentAt(3, 'acc-loan')],
            restoringId: 'pay-acc-loan-0001',
          }),
        },
      }

    case 'debts-restore-success':
      return {
        ...DEFAULT_TABS,
        note: 'Restored — and the notice says the payment went back to its own place by date, which may be further down.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-loan': history({
            payments: payments(DEBT_PAYMENTS_PAGE_LIMIT),
            hasNextPage: true,
            mutationNotice:
              'Payment restored. It went back to its own place in the history by date, so it may be further down the list.',
          }),
        },
      }

    case 'debts-restore-error-order':
      return {
        ...DEFAULT_TABS,
        note: 'Restore refused: the earlier reversed payments come back first.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-loan': history({
            includeArchived: true,
            reversedCount: 2,
            payments: [reversedPayment(1), reversedPayment(2), paymentAt(3, 'acc-loan')],
            mutationError:
              'Restore the earlier reversed payments first — they come back in the order they were reversed.',
          }),
        },
      }

    case 'debts-restore-error-overpay':
      return {
        ...DEFAULT_TABS,
        note: 'Restore refused: the headroom this reversal freed has since been used, so restoring would repay more than is owed.',
        debts: [card(LOAN, LOAN_DETAIL, '0.0000')],
        historyByAccount: {
          'acc-loan': history({
            includeArchived: true,
            reversedCount: 1,
            payments: [reversedPayment(1), paymentAt(2, 'acc-loan')],
            mutationError:
              'Restoring this payment would repay more than you owe. Reverse a newer payment first, or leave this one reversed.',
          }),
        },
      }

    case 'debts-restore-error-reconciled':
      return {
        ...DEFAULT_TABS,
        note: 'Refused: one of the payment legs is frozen by a completed reconciliation.',
        debts: [card(LOAN, LOAN_DETAIL, '32000.0000')],
        historyByAccount: {
          'acc-loan': history({
            includeArchived: true,
            reversedCount: 1,
            payments: [reversedPayment(1), paymentAt(2, 'acc-loan')],
            mutationError:
              'This payment is part of a completed reconciliation. Reopen that reconciliation first.',
          }),
        },
      }

    case 'debts-all-reversed':
      return {
        ...DEFAULT_TABS,
        note: 'Every payment on this debt has been reversed — an empty ACTIVE history, which is not the same as never having paid.',
        debts: [card(LOAN, LOAN_DETAIL, '50000.0000')],
        historyByAccount: {
          'acc-loan': history({ payments: [], reversedCount: 3 }),
        },
      }

    /* -------------------------------------------- the debt contract page */
    case 'debt-contract-loan':
      return {
        ...DEFAULT_CONTRACT,
        note: 'A loan with a complete contract: totals from the database, both schedules.',
        account: LOAN,
        debt: LOAN_DETAIL,
        owed: '32000.0000',
        progressPct: 36,
        totals: totals(),
        contractual: schedule(60, 36),
        current: schedule(18),
        history: history({ payments: payments(6) }),
        ratePeriods: [],
      }

    case 'debt-contract-card':
      return {
        ...DEFAULT_CONTRACT,
        note: 'A credit card: the payoff simulator, never an amortization schedule.',
        account: CARD,
        debt: CARD_DETAIL,
        owed: '4280.5000',
        progressPct: null,
        totals: totals({ principalPaid: '3200.0000', interestPaid: '0.0000', feePaid: '0.0000', totalPaid: '3200.0000', principalPaidDebt: '3200.0000', scheduledFulfilledCount: 0, paymentCount: 8 }),
        contractual: null,
        current: null,
        history: history({ currency: 'RON', payments: payments(4, { debt_account_id: 'acc-card', payment_kind: 'card_payment' }) }),
        ratePeriods: [],
      }

    case 'debt-contract-loading':
      return { ...DEFAULT_CONTRACT, isLoading: true, note: 'The accounts query is still in flight.', account: null, debt: null, owed: '0.0000', progressPct: null, totals: null, contractual: null, current: null, history: history({ payments: [] }), ratePeriods: [] }

    case 'debt-contract-error':
      return { ...DEFAULT_CONTRACT, isError: true, note: 'The load FAILED — distinct from "no such account".', account: null, debt: null, owed: '0.0000', progressPct: null, totals: null, contractual: null, current: null, history: history({ payments: [] }), ratePeriods: [] }

    case 'debt-contract-not-found':
      return { ...DEFAULT_CONTRACT, note: 'The load succeeded and found no such account.', account: null, debt: null, owed: '0.0000', progressPct: null, totals: null, contractual: null, current: null, history: history({ payments: [] }), ratePeriods: [] }

    case 'debt-contract-totals-loading':
      return {
        ...DEFAULT_CONTRACT,
        totalsLoading: true,
        note: 'The whole-history totals are pending — a placeholder, never a zero.',
        account: LOAN,
        debt: LOAN_DETAIL,
        owed: '32000.0000',
        progressPct: 36,
        totals: null,
        contractual: null,
        current: schedule(18),
        history: history({ payments: payments(6) }),
        ratePeriods: [],
      }

    case 'debt-contract-totals-error':
      return {
        ...DEFAULT_CONTRACT,
        note: 'The totals FAILED. "0.00 paid" would be a different claim entirely.',
        account: LOAN,
        debt: LOAN_DETAIL,
        owed: '32000.0000',
        progressPct: 36,
        totals: null,
        contractual: null,
        current: schedule(18),
        history: history({ payments: payments(6) }),
        ratePeriods: [],
      }

    case 'debt-contract-mixed-currency':
      return {
        ...DEFAULT_CONTRACT,
        note: 'Paid in lei AND euros: no single total exists, so none is shown.',
        account: LOAN,
        debt: LOAN_DETAIL,
        owed: '32000.0000',
        progressPct: 36,
        totals: totals({ sourceCurrency: null, sourceCurrencyCount: 2, principalPaidDebt: '25648.2000' }),
        contractual: schedule(60, 36),
        current: schedule(18),
        history: history({
          payments: [
            paymentAt(1, 'acc-loan', {
              source_currency: 'EUR',
              total_source_amount: '180.0000',
              principal_source_amount: '142.4900',
              interest_source_amount: '35.7100',
              fee_source_amount: '1.8000',
              principal_debt_amount: '712.4500',
              transfer_exchange_rate: '4.97500000',
            }),
            paymentAt(2, 'acc-loan'),
            paymentAt(3, 'acc-loan'),
          ],
        }),
        ratePeriods: [],
      }

    case 'debt-contract-missing-terms':
      return {
        ...DEFAULT_CONTRACT,
        note: 'A debt with no term and no first payment date — the page names what is missing.',
        account: LOAN,
        debt: detail({ id: 'debt-loan', account_id: 'acc-loan', original_term_installments: null, first_payment_date: null, next_payment_date: null, initial_principal: null, contract_status: 'incomplete' }),
        owed: '32000.0000',
        progressPct: null,
        totals: totals(),
        contractual: { ok: false, missing: ['originalPrincipal', 'term', 'firstPaymentDate'] },
        current: { ok: false, missing: ['term', 'firstPaymentDate'] },
        history: history({ payments: payments(3) }),
        ratePeriods: [],
      }

    case 'debt-contract-long-schedule':
      return {
        ...DEFAULT_CONTRACT,
        note: 'A 360-instalment mortgage — 24 rendered, then 24 at a time.',
        account: account({ id: 'acc-loan', name: 'Credit ipotecar', balance: '-240000.0000', initial_balance: '-300000.0000' }),
        debt: detail({ id: 'debt-loan', account_id: 'acc-loan', initial_principal: '300000.0000', original_term_installments: 360, term_months: 360, apr: '5.90', min_payment: '1780.0000', maturity_date: '2052-02-15' }),
        owed: '240000.0000',
        progressPct: 20,
        totals: totals({ scheduledFulfilledCount: 72, paymentCount: 72 }),
        contractual: schedule(360, 72, '300000.0000', '5.90'),
        current: schedule(288, 0, '240000.0000', '5.90'),
        history: history({ payments: payments(DEBT_PAYMENTS_PAGE_LIMIT), hasNextPage: true }),
        ratePeriods: [],
      }

    case 'debt-contract-variable':
      return {
        ...DEFAULT_CONTRACT,
        note: 'A variable-rate contract with a recorded rate history.',
        account: LOAN,
        debt: detail({ id: 'debt-loan', account_id: 'acc-loan', interest_rate_type: 'variable' }),
        owed: '32000.0000',
        progressPct: 36,
        totals: totals(),
        contractual: schedule(60, 36),
        current: schedule(18),
        history: history({ payments: payments(4) }),
        ratePeriods: RATE_PERIODS,
      }

    case 'debt-contract-paid-off':
      return {
        ...DEFAULT_CONTRACT,
        note: 'Fully repaid: nothing left to schedule.',
        account: account({ id: 'acc-loan', name: 'Credit auto', balance: '0.0000' }),
        debt: LOAN_DETAIL,
        owed: '0.0000',
        progressPct: 100,
        totals: totals({ principalPaid: '50000.0000', totalPaid: '58200.0000', principalPaidDebt: '50000.0000', scheduledFulfilledCount: 60, paymentCount: 60 }),
        contractual: schedule(60, 60),
        current: NOTHING_LEFT,
        history: history({ payments: payments(5) }),
        ratePeriods: [],
      }

    case 'debt-contract-viewer':
      return {
        ...DEFAULT_CONTRACT,
        canWrite: false,
        note: 'A viewer on the contract page: no edit, no simulator, no reverse.',
        account: LOAN,
        debt: LOAN_DETAIL,
        owed: '32000.0000',
        progressPct: 36,
        totals: totals(),
        contractual: schedule(60, 36),
        current: schedule(18),
        history: history({ canWrite: false, payments: payments(4) }),
        ratePeriods: [],
      }

    case 'debt-contract-reversed':
      return {
        ...DEFAULT_CONTRACT,
        note: 'A reversed payment in the contract history — excluded from every total above it.',
        account: LOAN,
        debt: LOAN_DETAIL,
        owed: '32000.0000',
        progressPct: 36,
        totals: totals({ archivedCount: 1, paymentCount: 35 }),
        contractual: schedule(60, 35),
        current: schedule(18),
        history: history({
          includeArchived: true,
          reversedCount: 1,
          payments: [reversedPayment(1), paymentAt(2, 'acc-loan'), paymentAt(3, 'acc-loan')],
        }),
        ratePeriods: [],
      }
  }
}
