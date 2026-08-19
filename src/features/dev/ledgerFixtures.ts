import { bounded } from '@/features/reconciliation/queryScope'
import { LEDGER_QUERY_LIMIT } from '@/features/money/ledgerContract'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import type { LedgerTransaction } from '@/features/money/ledgerModel'
import type { AccountView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 9b-d-a — static fixtures for the per-account ledger preview.
 *
 * Dev-only, and only ever imported by the `/dev/app-shell/:context?` harness,
 * which is itself gated behind `import.meta.env.DEV || VITE_E2E` — so none of
 * this reaches a production bundle.
 *
 * These are FIXTURES, not a second implementation: they supply the rows a
 * query would have returned, and the real `buildLedgerView()` derives every
 * figure from them. Nothing here computes a balance, a sign or a running
 * total; if it did, a preview could look right while the product was wrong.
 */

export const LEDGER_SCENARIOS = [
  'ledger-complete',
  'ledger-empty-zero',
  'ledger-empty-opening-balance',
  'ledger-loading',
  'ledger-error',
  'ledger-partial-error',
  'ledger-truncated',
  'ledger-exact-limit',
  'ledger-transfer-source',
  'ledger-transfer-destination',
  'ledger-liability',
  'ledger-savings',
  'ledger-cleared',
  'ledger-long-content',
  'ledger-100-rows',
] as const

export type LedgerScenario = (typeof LEDGER_SCENARIOS)[number]

export function isLedgerScenario(value: string | undefined): value is LedgerScenario {
  return LEDGER_SCENARIOS.includes(value as LedgerScenario)
}

export const LEDGER_SCENARIO_LABEL: Record<LedgerScenario, string> = {
  'ledger-complete': 'Ledger: complete history',
  'ledger-empty-zero': 'Ledger: empty, zero opening',
  'ledger-empty-opening-balance': 'Ledger: empty, opening balance',
  'ledger-loading': 'Ledger: loading',
  'ledger-error': 'Ledger: read failed',
  'ledger-partial-error': 'Ledger: partial failure',
  'ledger-truncated': 'Ledger: truncated',
  'ledger-exact-limit': 'Ledger: exactly at the limit',
  'ledger-transfer-source': 'Ledger: transfer (source side)',
  'ledger-transfer-destination': 'Ledger: transfer (destination side)',
  'ledger-liability': 'Ledger: liability account',
  'ledger-savings': 'Ledger: savings account',
  'ledger-cleared': 'Ledger: cleared / pending',
  'ledger-long-content': 'Ledger: long content (scroll)',
  'ledger-100-rows': 'Ledger: 100 rows',
}

/* ------------------------------------------------------------------ accounts */

const ACCOUNT_ID = 'acc-checking'
const OTHER_ID = 'acc-savings'
const EUR_ID = 'acc-eur'
const CARD_ID = 'acc-card'

function account(over: Partial<AccountView> = {}): AccountView {
  return {
    id: ACCOUNT_ID,
    name: 'Fixture current account',
    type: 'checking',
    currency: 'RON',
    initial_balance: '1000.0000',
    institution: 'Fixture Bank',
    include_in_net_worth: true,
    is_liability: false,
    available_for_spending: true,
    is_archived: false,
    // Set per scenario to the figure `account_balances` would return, so the
    // preview can prove the replayed total equals the authority's.
    balance: '1000.0000',
    overdraft_limit: null,
    ...over,
  }
}

export const LEDGER_ACCOUNT_NAMES: Record<string, string> = {
  [ACCOUNT_ID]: 'Fixture current account',
  [OTHER_ID]: 'Fixture savings',
  [EUR_ID]: 'Fixture EUR account',
  [CARD_ID]: 'Fixture credit card',
}

export const LEDGER_CATEGORY_NAMES: Record<string, string> = {
  'cat-groceries': 'Groceries',
  'cat-salary': 'Salary',
  'cat-fees': 'Fees',
}

/* -------------------------------------------------------------- transactions */

let seq = 0
function txn(over: Partial<LedgerTransaction> = {}): LedgerTransaction {
  seq += 1
  const id = over.id ?? `tx-${String(seq).padStart(3, '0')}`
  return {
    type: 'expense',
    status: 'cleared',
    source: 'manual',
    account_id: ACCOUNT_ID,
    category_id: 'cat-groceries',
    amount: '120.0000',
    currency: 'RON',
    to_account_id: null,
    to_amount: null,
    to_currency: null,
    merchant: 'Fixture Market',
    description: 'Fixture grocery run',
    occurred_at: '2026-03-02',
    created_at: '2026-03-02T10:00:00.000Z',
    base_amount: null,
    is_archived: false,
    ...over,
    // Last, so a caller's `id` and the generated fallback can never disagree.
    id,
  }
}

/**
 * The core history: an opening balance of 1000, then five operations whose
 * signed effects are +4200, -120, -80, -19 and +250 → a final balance of
 * 5231. The `balance` on the account below is that same figure, so the
 * preview's own check has something real to compare against.
 */
export const CORE_ROWS: LedgerTransaction[] = [
  txn({
    id: 'tx-salary',
    type: 'income',
    category_id: 'cat-salary',
    amount: '4200.0000',
    description: 'Fixture salary',
    merchant: null,
    occurred_at: '2026-03-01',
    created_at: '2026-03-01T08:00:00.000Z',
  }),
  txn({ id: 'tx-grocery', amount: '120.0000', occurred_at: '2026-03-02' }),
  txn({
    id: 'tx-transport',
    amount: '80.0000',
    description: 'Fixture transport pass',
    occurred_at: '2026-03-05',
    created_at: '2026-03-05T09:30:00.000Z',
  }),
  txn({
    id: 'tx-coffee',
    amount: '19.0000',
    description: 'Fixture coffee',
    occurred_at: '2026-03-09',
    created_at: '2026-03-09T07:15:00.000Z',
  }),
  txn({
    id: 'tx-adjust',
    type: 'adjustment',
    category_id: null,
    amount: '250.0000',
    description: 'Fixture correction after a bank fee refund',
    merchant: null,
    occurred_at: '2026-03-11',
    created_at: '2026-03-11T12:00:00.000Z',
  }),
]

/** 1000 + 4200 − 120 − 80 − 19 + 250 */
const CORE_BALANCE = '5231.0000'

/** Two rows sharing an instant, separated only by id — the tiebreaker case. */
const SAME_INSTANT: LedgerTransaction[] = [
  txn({
    id: 'tx-aaa',
    amount: '10.0000',
    description: 'Fixture same-instant A',
    occurred_at: '2026-03-12',
    created_at: '2026-03-12T09:00:00.000Z',
  }),
  txn({
    id: 'tx-bbb',
    amount: '15.0000',
    description: 'Fixture same-instant B',
    occurred_at: '2026-03-12',
    created_at: '2026-03-12T09:00:00.000Z',
  }),
]

/** The source leg of an out-going transfer: −500 on THIS account. */
const TRANSFER_OUT = txn({
  id: 'tx-transfer-out',
  type: 'transfer',
  category_id: null,
  account_id: ACCOUNT_ID,
  to_account_id: OTHER_ID,
  amount: '500.0000',
  currency: 'RON',
  to_amount: '500.0000',
  to_currency: 'RON',
  description: 'Fixture transfer to savings',
  merchant: null,
  occurred_at: '2026-03-07',
  created_at: '2026-03-07T11:00:00.000Z',
})

/**
 * The SAME transfer row, read from the destination account. Cross-currency on
 * purpose: 500 RON leaves the current account and 100 EUR arrives, so a page
 * that used the wrong leg would show the wrong number AND the wrong currency.
 */
const TRANSFER_IN_CROSS_CURRENCY = txn({
  id: 'tx-transfer-fx',
  type: 'transfer',
  category_id: null,
  account_id: ACCOUNT_ID,
  to_account_id: EUR_ID,
  amount: '500.0000',
  currency: 'RON',
  to_amount: '100.0000',
  to_currency: 'EUR',
  description: 'Fixture transfer to the EUR account',
  merchant: null,
  occurred_at: '2026-03-08',
  created_at: '2026-03-08T13:00:00.000Z',
})

function repeat(count: number, make: (index: number) => LedgerTransaction): LedgerTransaction[] {
  return Array.from({ length: count }, (_, index) => make(index))
}

/** `count` identical-shaped expenses of 10.00, oldest first. */
function filler(count: number, prefix: string): LedgerTransaction[] {
  return repeat(count, (index) =>
    txn({
      id: `${prefix}-${String(index).padStart(3, '0')}`,
      amount: '10.0000',
      description: `Fixture recurring charge ${index + 1}`,
      occurred_at: `2026-01-${String((index % 28) + 1).padStart(2, '0')}`,
      created_at: `2026-01-${String((index % 28) + 1).padStart(2, '0')}T06:00:00.000Z`,
    }),
  )
}

/* ------------------------------------------------------------------ fixture */

export interface LedgerFixture {
  routeUnderTest: string
  account: AccountView
  /** Already bounded — rows plus the truth about truncation. */
  list: BoundedList<LedgerTransaction>
  isLoading: boolean
  isError: boolean
  /** True when the LEDGER failed but the account details did not. */
  partialError: boolean
}

function fixture(over: Partial<LedgerFixture> = {}): LedgerFixture {
  return {
    routeUnderTest: '/app/money/:accountId',
    account: account({ balance: CORE_BALANCE }),
    list: bounded([...CORE_ROWS].reverse(), LEDGER_QUERY_LIMIT),
    isLoading: false,
    isError: false,
    partialError: false,
    ...over,
  }
}

/** Newest-first, exactly as the database returns it. */
function newestFirst(rows: LedgerTransaction[]): LedgerTransaction[] {
  return [...rows].sort((a, b) => {
    if (a.occurred_at !== b.occurred_at) return a.occurred_at < b.occurred_at ? 1 : -1
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
  })
}

export function ledgerFixtureFor(scenario: LedgerScenario): LedgerFixture {
  switch (scenario) {
    case 'ledger-complete':
      return fixture({
        list: bounded(newestFirst([...CORE_ROWS, ...SAME_INSTANT]), LEDGER_QUERY_LIMIT),
        account: account({ balance: '5206.0000' }), // 5231 − 10 − 15
      })

    case 'ledger-empty-zero':
      return fixture({
        account: account({ initial_balance: '0.0000', balance: '0.0000' }),
        list: bounded([], LEDGER_QUERY_LIMIT),
      })

    case 'ledger-empty-opening-balance':
      return fixture({
        account: account({ initial_balance: '2500.0000', balance: '2500.0000' }),
        list: bounded([], LEDGER_QUERY_LIMIT),
      })

    case 'ledger-loading':
      return fixture({ isLoading: true, list: bounded([], LEDGER_QUERY_LIMIT) })

    case 'ledger-error':
    case 'ledger-partial-error':
      // Both render the same way on purpose: a failed ledger read IS a partial
      // failure. The account header, balance and actions above stay usable.
      return fixture({ isError: true, partialError: true, list: bounded([], LEDGER_QUERY_LIMIT) })

    case 'ledger-truncated': {
      // 101 rows come back for a cap of 100 — the sentinel proves there is more.
      const rows = newestFirst([...CORE_ROWS, ...filler(96, 'old')])
      return fixture({
        list: bounded(rows, LEDGER_QUERY_LIMIT),
        account: account({ balance: '4271.0000' }), // never replayed: truncated
      })
    }

    case 'ledger-exact-limit': {
      // Exactly 100 rows and NO sentinel: complete, and must not be reported
      // as truncated just because it filled the cap.
      const rows = newestFirst([...CORE_ROWS, ...filler(95, 'exact')])
      return fixture({
        list: bounded(rows, LEDGER_QUERY_LIMIT),
        account: account({ balance: '4281.0000' }), // 5231 − 95 × 10
      })
    }

    case 'ledger-transfer-source':
      return fixture({
        list: bounded(newestFirst([...CORE_ROWS, TRANSFER_OUT]), LEDGER_QUERY_LIMIT),
        account: account({ balance: '4731.0000' }), // 5231 − 500
      })

    case 'ledger-transfer-destination':
      // The SAME transfer row, seen from the EUR account: +100 EUR, not 500 RON.
      return fixture({
        account: account({
          id: EUR_ID,
          name: 'Fixture EUR account',
          currency: 'EUR',
          initial_balance: '400.0000',
          balance: '500.0000',
        }),
        list: bounded([TRANSFER_IN_CROSS_CURRENCY], LEDGER_QUERY_LIMIT),
      })

    case 'ledger-liability':
      // A card: the balance is negative (money owed). Paying it is a transfer
      // IN, which reduces the debt; spending on it is an expense.
      return fixture({
        account: account({
          id: CARD_ID,
          name: 'Fixture credit card',
          type: 'card',
          is_liability: true,
          available_for_spending: false,
          initial_balance: '0.0000',
          balance: '-140.0000',
        }),
        list: bounded(
          newestFirst([
            txn({
              id: 'tx-card-buy',
              account_id: CARD_ID,
              amount: '340.0000',
              description: 'Fixture card purchase',
              occurred_at: '2026-03-03',
              created_at: '2026-03-03T10:00:00.000Z',
            }),
            txn({
              id: 'tx-card-pay',
              type: 'transfer',
              category_id: null,
              account_id: ACCOUNT_ID,
              to_account_id: CARD_ID,
              amount: '200.0000',
              to_amount: '200.0000',
              to_currency: 'RON',
              description: 'Fixture card payment',
              merchant: null,
              occurred_at: '2026-03-10',
              created_at: '2026-03-10T10:00:00.000Z',
            }),
          ]),
          LEDGER_QUERY_LIMIT,
        ),
      })

    case 'ledger-savings':
      return fixture({
        account: account({
          id: OTHER_ID,
          name: 'Fixture savings',
          type: 'savings',
          available_for_spending: false,
          initial_balance: '3000.0000',
          balance: '3500.0000',
        }),
        list: bounded(
          [
            txn({
              id: 'tx-savings-in',
              type: 'transfer',
              category_id: null,
              account_id: ACCOUNT_ID,
              to_account_id: OTHER_ID,
              amount: '500.0000',
              to_amount: '500.0000',
              to_currency: 'RON',
              description: 'Fixture transfer to savings',
              merchant: null,
              occurred_at: '2026-03-07',
              created_at: '2026-03-07T11:00:00.000Z',
            }),
          ],
          LEDGER_QUERY_LIMIT,
        ),
      })

    case 'ledger-cleared':
      return fixture({
        list: bounded(
          newestFirst([
            ...CORE_ROWS,
            txn({
              id: 'tx-pending',
              status: 'pending',
              amount: '45.0000',
              description: 'Fixture pending card hold',
              occurred_at: '2026-03-13',
              created_at: '2026-03-13T18:00:00.000Z',
            }),
          ]),
          LEDGER_QUERY_LIMIT,
        ),
        account: account({ balance: '5186.0000' }), // pending still counts
      })

    case 'ledger-long-content':
      return fixture({
        list: bounded(
          newestFirst(
            repeat(24, (index) =>
              txn({
                id: `tx-long-${String(index).padStart(3, '0')}`,
                amount: '203.0000',
                description:
                  `Fixture recurring charge ${index + 1} with a deliberately long ` +
                  'description to prove wrapping without clipping the amount',
                occurred_at: `2026-02-${String((index % 28) + 1).padStart(2, '0')}`,
                created_at: `2026-02-${String((index % 28) + 1).padStart(2, '0')}T06:00:00.000Z`,
              }),
            ),
          ),
          LEDGER_QUERY_LIMIT,
        ),
        account: account({ balance: '-3872.0000' }), // 1000 − 24 × 203
      })

    case 'ledger-100-rows': {
      const rows = newestFirst(filler(100, 'row'))
      return fixture({
        list: bounded(rows, LEDGER_QUERY_LIMIT),
        account: account({ balance: '0.0000' }), // 1000 − 100 × 10
      })
    }
  }
}
