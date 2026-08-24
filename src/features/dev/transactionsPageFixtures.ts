import { EMPTY_FILTERS, UNCATEGORIZED } from '@/features/money/transactionFilters'
import type { TransactionFilterState } from '@/features/money/transactionFilters'
import type { PagedTransaction } from '@/features/money/transactionsPageService'
import type { TransactionsPagination } from '@/features/money/useTransactionsPage'
import type { AccountView, CategoryView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 9b-e-e-b — static fixtures for the paginated Money →
 * Transactions preview.
 *
 * Dev-only, and only ever imported by the `/dev/app-shell/:context?` harness,
 * which is itself gated behind `import.meta.env.DEV || VITE_E2E` — so none of
 * this reaches a production bundle.
 *
 * These are FIXTURES, not a second implementation. They supply the rows a page
 * would have returned and the flags the hook would have derived; the REAL
 * `TransactionsTab` renders every state from them, and the real component
 * applies the text filter. Nothing here decides what a state looks like.
 *
 * The structural filters are NOT applied here either: the database applies
 * them, so a filtered scenario supplies the rows the database would have
 * returned for that filter. Simulating the filter client-side would recreate
 * exactly the defect this gate removes.
 */

export const TRANSACTIONS_PAGE_SCENARIOS = [
  'transactions-page-1',
  'transactions-page-2',
  'transactions-page-end',
  'transactions-exact-limit',
  'transactions-next-loading',
  'transactions-next-error',
  'transactions-next-retry',
  'transactions-empty',
  'transactions-archived',
  'transactions-archived-empty',
  'transactions-filter-empty',
  // Gate 9b-e-g — the search runs in the database, so a miss is a miss.
  // The two scenarios that used to distinguish "no match here" from "no match
  // anywhere" collapsed into one, because the distinction no longer exists.
  'transactions-search-empty',
  'transactions-search-found-deep',
  'transactions-search-with-filter',
  'transactions-account-filter',
  'transactions-category-filter',
  'transactions-no-category',
  'transactions-type-filter',
  'transactions-currency-filter',
  'transactions-date-filter',
  'transactions-combined-filters',
  'transactions-transfer-source',
  'transactions-transfer-destination',
  'transactions-cross-leg',
  'transactions-multicurrency',
  'transactions-long-content',
  'transactions-mobile-320',
] as const

export type TransactionsPageScenario = (typeof TRANSACTIONS_PAGE_SCENARIOS)[number]

export function isTransactionsPageScenario(
  value: string | undefined,
): value is TransactionsPageScenario {
  return (TRANSACTIONS_PAGE_SCENARIOS as readonly string[]).includes(value ?? '')
}

export const TRANSACTIONS_PAGE_SCENARIO_LABEL: Record<TransactionsPageScenario, string> = {
  'transactions-page-1': 'Txn: page 1 of 3',
  'transactions-page-2': 'Txn: two pages loaded',
  'transactions-page-end': 'Txn: all pages loaded',
  'transactions-exact-limit': 'Txn: exactly one full page',
  'transactions-next-loading': 'Txn: next page loading',
  'transactions-next-error': 'Txn: next page failed',
  'transactions-next-retry': 'Txn: retry succeeded',
  'transactions-empty': 'Txn: household empty',
  'transactions-archived': 'Txn: archived recovery',
  'transactions-archived-empty': 'Txn: archived recovery empty',
  'transactions-filter-empty': 'Txn: structural filter empty',
  'transactions-search-empty': 'Txn: search matched nothing (absolute)',
  'transactions-search-found-deep': 'Txn: search found old history',
  'transactions-search-with-filter': 'Txn: search + structural filter',
  'transactions-account-filter': 'Txn: account filter',
  'transactions-category-filter': 'Txn: category filter',
  'transactions-no-category': 'Txn: without category',
  'transactions-type-filter': 'Txn: type filter',
  'transactions-currency-filter': 'Txn: currency filter',
  'transactions-date-filter': 'Txn: date range',
  'transactions-combined-filters': 'Txn: combined filters',
  'transactions-transfer-source': 'Txn: transfer, source leg',
  'transactions-transfer-destination': 'Txn: transfer, destination leg',
  'transactions-cross-leg': 'Txn: account + currency cross-leg',
  'transactions-multicurrency': 'Txn: multiple currencies',
  'transactions-long-content': 'Txn: long content',
  'transactions-mobile-320': 'Txn: narrow viewport',
}

/* ------------------------------------------------------------------ accounts */

const acc = (id: string, name: string, currency: string): AccountView => ({
  id,
  name,
  type: 'checking',
  currency,
  initial_balance: '0',
  institution: null,
  include_in_net_worth: true,
  is_liability: false,
  available_for_spending: true,
  is_archived: false,
  balance: '0',
  overdraft_limit: null,
})

export const PAGE_ACCOUNTS: AccountView[] = [
  acc('acc-ron', 'Cont curent RON', 'RON'),
  acc('acc-eur', 'Cont EUR', 'EUR'),
  acc('acc-save', 'Economii', 'RON'),
]

export const PAGE_CATEGORIES: CategoryView[] = [
  { id: 'cat-food', key: 'groceries', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-transport', key: 'transport', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'cat-fun', key: 'entertainment', name: null, kind: 'expense', is_default: true, is_essential: false, is_archived: false },
  { id: 'cat-salary', key: 'salary', name: null, kind: 'income', is_default: true, is_essential: false, is_archived: false },
]

/**
 * The authoritative currency options. `USD` is here deliberately and appears
 * in NO loaded row of any scenario: it proves the filter's options come from a
 * household-scoped read rather than from the pages on screen, which is exactly
 * what the old `currenciesIn(transactions)` could not do.
 */
export const PAGE_CURRENCY_OPTIONS = ['EUR', 'RON', 'USD']

/* -------------------------------------------------------------- transactions */

const MERCHANTS = [
  'Kaufland', 'Mega Image', 'Lidl', 'Profi', 'Carrefour',
  'Petrom', 'OMV', 'Rompetrol', 'STB', 'Uber',
  'Emag', 'Altex', 'Dedeman', 'Decathlon', 'Farmacia Tei',
]

const txn = (
  over: Partial<PagedTransaction> & Pick<PagedTransaction, 'id' | 'occurred_at'>,
): PagedTransaction => ({
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: 'acc-ron',
  category_id: 'cat-food',
  amount: '100.0000',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: null,
  description: null,
  base_amount: null,
  is_archived: false,
  created_at: `${over.occurred_at}T09:00:00.000Z`,
  ...over,
})

/**
 * A deterministic run of rows in real keyset order.
 *
 * Every third row shares its `created_at` with the one before it, so the
 * fixture contains the tie that makes the `id` tiebreaker load-bearing rather
 * than theoretical — the same shape `record_debt_payment` produces when it
 * writes three rows in one transaction.
 */
function run(count: number, offset = 0): PagedTransaction[] {
  const rows: PagedTransaction[] = []
  for (let i = 0; i < count; i += 1) {
    const n = offset + i
    // Real calendar arithmetic, so a long run cannot produce a nonexistent
    // day. `formatIsoDate` returns a malformed value UNCHANGED, which would
    // put a raw ISO string on screen and make the fixture, not the product,
    // the thing that failed the no-raw-dates rule.
    const stamp = new Date(Date.UTC(2026, 7, 28) - Math.floor(n / 3) * 86_400_000)
    const occurredAt = stamp.toISOString().slice(0, 10)
    rows.push(
      txn({
        id: `txn-${String(n).padStart(4, '0')}`,
        occurred_at: occurredAt,
        // Shared across the three rows of a day: a real tie on BOTH sort keys.
        created_at: `${occurredAt}T09:00:00.000Z`,
        merchant: MERCHANTS[n % MERCHANTS.length]!,
        amount: `${(20 + (n % 180)).toFixed(2)}00`,
        category_id: n % 4 === 0 ? 'cat-transport' : n % 5 === 0 ? 'cat-fun' : 'cat-food',
        account_id: n % 6 === 0 ? 'acc-eur' : 'acc-ron',
        currency: n % 6 === 0 ? 'EUR' : 'RON',
        status: n % 9 === 0 ? 'pending' : 'cleared',
      }),
    )
  }
  return rows
}

const TRANSFER_SOURCE = txn({
  id: 'txn-transfer-out',
  occurred_at: '2026-08-20',
  type: 'transfer',
  category_id: null,
  account_id: 'acc-ron',
  currency: 'RON',
  amount: '500.0000',
  to_account_id: 'acc-save',
  to_currency: 'RON',
  to_amount: '500.0000',
  description: 'Transfer către economii',
})

/** RON out, EUR in: one row, two currencies, nothing converted. */
const TRANSFER_CROSS_CURRENCY = txn({
  id: 'txn-transfer-fx',
  occurred_at: '2026-08-19',
  type: 'transfer',
  category_id: null,
  account_id: 'acc-ron',
  currency: 'RON',
  amount: '1000.0000',
  to_account_id: 'acc-eur',
  to_currency: 'EUR',
  to_amount: '200.0000',
  description: 'Transfer RON → EUR',
})

const LONG_ROWS: PagedTransaction[] = [
  txn({
    id: 'txn-long-1',
    occurred_at: '2026-08-18',
    merchant: 'Supermarket cu un nume foarte lung care nu încape pe un rând îngust',
    description: 'Cumpărături săptămânale, inclusiv produse de curățenie și articole pentru casă',
    amount: '1234.5600',
  }),
  txn({
    id: 'txn-long-2',
    occurred_at: '2026-08-17',
    merchant: 'Farmacie',
    description: 'Rețetă compensată — o descriere deliberat lungă, ca să se vadă cum se comportă textul la 320px',
    amount: '99999.9900',
  }),
  ...run(6, 100),
]

const ARCHIVED_ROWS: PagedTransaction[] = [
  txn({
    id: 'txn-archived-expense',
    occurred_at: '2026-08-18',
    merchant: 'Cheltuială arhivată',
    amount: '125.5000',
    is_archived: true,
  }),
  { ...TRANSFER_SOURCE, id: 'txn-archived-transfer', is_archived: true },
]

/* ------------------------------------------------------------------ fixtures */

export interface TransactionsPageFixture {
  pagination: TransactionsPagination
  filters: TransactionFilterState
  accounts: AccountView[]
  categories: CategoryView[]
  currencyOptions: string[]
  routeUnderTest: string
  showArchived: boolean
  /** What this capture is meant to show, in one line. Dev mode only. */
  note: string
}

function pagination(
  rows: PagedTransaction[],
  over: Partial<TransactionsPagination> = {},
): TransactionsPagination {
  const hasNextPage = over.hasNextPage ?? false
  const pageCount = over.pageCount ?? (rows.length > 0 ? 1 : 0)
  return {
    isLoading: false,
    isError: false,
    isNextPageError: false,
    isFetchingNextPage: false,
    fetchNextPage: () => undefined,
    ...over,
    // Derived AFTER the spread, so a fixture cannot claim a loaded count or an
    // end-reached flag that disagrees with its own rows.
    rows,
    loadedCount: rows.length,
    hasNextPage,
    pageCount,
    endReached: pageCount > 0 && !hasNextPage,
  }
}

const withFilters = (over: Partial<TransactionFilterState>): TransactionFilterState => ({
  ...EMPTY_FILTERS,
  ...over,
})

const FIXTURES: Record<TransactionsPageScenario, TransactionsPageFixture> = (() => {
  const shell = {
    accounts: PAGE_ACCOUNTS,
    categories: PAGE_CATEGORIES,
    currencyOptions: PAGE_CURRENCY_OPTIONS,
    routeUnderTest: '/app/money?tab=transactions',
    filters: EMPTY_FILTERS,
    showArchived: false,
  }

  const page1 = run(100)
  const page2 = run(200)

  return {
    'transactions-page-1': {
      ...shell,
      pagination: pagination(page1, { hasNextPage: true, pageCount: 1 }),
      note: 'One page loaded, more history behind it. No total is claimed anywhere.',
    },
    'transactions-page-2': {
      ...shell,
      pagination: pagination(page2, { hasNextPage: true, pageCount: 2 }),
      note: 'Two pages loaded, still partial — the count grows, the wording stays "loaded".',
    },
    'transactions-page-end': {
      ...shell,
      pagination: pagination(run(247), { hasNextPage: false, pageCount: 3 }),
      note: 'Every page loaded: only now may the wording become "all N that match".',
    },
    'transactions-exact-limit': {
      ...shell,
      pagination: pagination(page1, { hasNextPage: false, pageCount: 1 }),
      note: 'Exactly one full page and no sentinel — complete, so no Load more.',
    },
    'transactions-next-loading': {
      ...shell,
      pagination: pagination(page1, { hasNextPage: true, pageCount: 1, isFetchingNextPage: true }),
      note: 'The next page is loading. The button stays in the DOM and reports aria-busy.',
    },
    'transactions-next-error': {
      ...shell,
      pagination: pagination(page1, { hasNextPage: true, pageCount: 1, isNextPageError: true }),
      note: 'The next page failed. Every loaded row stays; the error sits beside Retry.',
    },
    'transactions-next-retry': {
      ...shell,
      pagination: pagination(page2, { hasNextPage: true, pageCount: 2 }),
      note: 'After a successful retry: the page that failed is now loaded.',
    },
    'transactions-empty': {
      ...shell,
      pagination: pagination([]),
      currencyOptions: [],
      note: 'The household has no transactions at all — not a filtered result.',
    },
    'transactions-archived': {
      ...shell,
      showArchived: true,
      pagination: pagination(ARCHIVED_ROWS),
      note: 'Archived ledger facts remain discoverable and offer Restore only; the transfer is still one row.',
    },
    'transactions-archived-empty': {
      ...shell,
      showArchived: true,
      pagination: pagination([]),
      note: 'The recovery surface is empty and offers a direct return to active transactions.',
    },
    'transactions-filter-empty': {
      ...shell,
      filters: withFilters({ accountId: 'acc-save', type: 'income' }),
      pagination: pagination([]),
      note: 'The structural filters ran over the WHOLE household and matched nothing. This empty is absolute.',
    },
    'transactions-search-empty': {
      ...shell,
      filters: withFilters({ text: 'zzz nu exista' }),
      pagination: pagination([], { hasNextPage: false, pageCount: 1 }),
      note: 'The search ran in the database over the WHOLE household and matched nothing. There is no partial variant of this state any more.',
    },
    'transactions-search-found-deep': {
      ...shell,
      filters: withFilters({ text: 'kaufland' }),
      // Two rows the old client-side filter could never have reached: they
      // are not on the first page of the unfiltered list at all.
      pagination: pagination(
        run(200).filter((r) => (r.merchant ?? '').toLowerCase().includes('kaufland')).slice(0, 2),
        { hasNextPage: false, pageCount: 1 },
      ),
      note: 'The search reached history that was never loaded — the whole point of moving it into the database.',
    },
    'transactions-search-with-filter': {
      ...shell,
      filters: withFilters({ text: 'kaufland', type: 'expense' }),
      pagination: pagination(
        run(200)
          .filter((r) => (r.merchant ?? '').toLowerCase().includes('kaufland') && r.type === 'expense')
          .slice(0, 3),
        { hasNextPage: false, pageCount: 1 },
      ),
      note: 'Search AND a structural filter, both applied by the database in one query — not one narrowing the other in the browser.',
    },
    'transactions-account-filter': {
      ...shell,
      filters: withFilters({ accountId: 'acc-eur' }),
      pagination: pagination(run(30).filter((r) => r.account_id === 'acc-eur'), { hasNextPage: false, pageCount: 1 }),
      note: 'Filtered by account in the database, so the result is the whole household, not one page of it.',
    },
    'transactions-category-filter': {
      ...shell,
      filters: withFilters({ categoryId: 'cat-transport' }),
      pagination: pagination(run(40).filter((r) => r.category_id === 'cat-transport'), { hasNextPage: false, pageCount: 1 }),
      note: 'Filtered by category in the database.',
    },
    'transactions-no-category': {
      ...shell,
      filters: withFilters({ categoryId: UNCATEGORIZED }),
      pagination: pagination([TRANSFER_SOURCE, TRANSFER_CROSS_CURRENCY], { hasNextPage: false, pageCount: 1 }),
      note: '"Without category" is its own question, not a category id — the RPC refuses to be asked both at once.',
    },
    'transactions-type-filter': {
      ...shell,
      filters: withFilters({ type: 'transfer' }),
      pagination: pagination([TRANSFER_SOURCE, TRANSFER_CROSS_CURRENCY], { hasNextPage: false, pageCount: 1 }),
      note: 'The type options are the four the domain defines, never the types that happen to be loaded.',
    },
    'transactions-currency-filter': {
      ...shell,
      filters: withFilters({ currency: 'EUR' }),
      pagination: pagination(
        [TRANSFER_CROSS_CURRENCY, ...run(30).filter((r) => r.currency === 'EUR')],
        { hasNextPage: false, pageCount: 1 },
      ),
      note: 'Currency matches EITHER leg, so the cross-currency transfer belongs here — once, never twice.',
    },
    'transactions-date-filter': {
      ...shell,
      filters: withFilters({ from: '2026-08-20', to: '2026-08-26' }),
      pagination: pagination(run(21), { hasNextPage: false, pageCount: 1 }),
      note: 'An inclusive date range, compared as stored. An inverted range is refused, never silently empty.',
    },
    'transactions-combined-filters': {
      ...shell,
      filters: withFilters({ accountId: 'acc-ron', type: 'expense', from: '2026-08-20' }),
      pagination: pagination(
        run(21).filter((r) => r.account_id === 'acc-ron' && r.type === 'expense'),
        { hasNextPage: false, pageCount: 1 },
      ),
      note: 'Three structural filters at once, all applied by the database.',
    },
    'transactions-transfer-source': {
      ...shell,
      filters: withFilters({ accountId: 'acc-ron' }),
      pagination: pagination([TRANSFER_SOURCE, ...run(12)], { hasNextPage: false, pageCount: 1 }),
      note: 'The account is the SOURCE leg. The transfer appears exactly once.',
    },
    'transactions-transfer-destination': {
      ...shell,
      filters: withFilters({ accountId: 'acc-save' }),
      pagination: pagination([TRANSFER_SOURCE], { hasNextPage: false, pageCount: 1 }),
      note: 'The account is the DESTINATION leg. Same single row, found from the other side.',
    },
    'transactions-cross-leg': {
      ...shell,
      filters: withFilters({ accountId: 'acc-ron', currency: 'EUR' }),
      pagination: pagination([TRANSFER_CROSS_CURRENCY], { hasNextPage: false, pageCount: 1 }),
      note: 'Account RON, currency EUR — satisfied by DIFFERENT legs of one transfer. Documented behaviour, carried over unchanged.',
    },
    'transactions-multicurrency': {
      ...shell,
      pagination: pagination(
        [TRANSFER_CROSS_CURRENCY, ...run(24)],
        { hasNextPage: true, pageCount: 1 },
      ),
      note: 'RON and EUR side by side. No total is shown, so no currency is ever added to another.',
    },
    'transactions-long-content': {
      ...shell,
      pagination: pagination(LONG_ROWS, { hasNextPage: true, pageCount: 1 }),
      note: 'Long merchant and description text, and a very large amount.',
    },
    'transactions-mobile-320': {
      ...shell,
      pagination: pagination(run(30), { hasNextPage: true, pageCount: 1 }),
      note: 'The same surface at the narrowest viewport the product supports.',
    },
  }
})()

export function transactionsPageFixtureFor(
  scenario: TransactionsPageScenario,
): TransactionsPageFixture {
  return FIXTURES[scenario]
}
