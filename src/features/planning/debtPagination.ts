/**
 * Premium 1.0 Gate 10-b — the constants the Debts area's read contract depends
 * on, in one place so a test can assert them rather than restate a magic
 * number.
 */

/**
 * The page size of `list_debt_payments_page`.
 *
 * Twenty, not a hundred: a debt's payment history is read as a list of events
 * — "did that instalment go through", "when did I last pay extra" — and the
 * answer is almost always in the newest handful. A page that a person can
 * actually scan is worth more here than one that pre-loads five years.
 *
 * The database normalises anything out of range to its own ceiling of 100, so
 * the client and the server agree by construction rather than by comment.
 */
export const DEBT_PAYMENTS_PAGE_LIMIT = 20

/**
 * In the query key, so a cache entry written by the old household-wide
 * `listDebtPayments` can never be read back by the paginated hook.
 */
export const DEBT_PAYMENTS_PAGE_CONTRACT = 'keyset-v1'

/**
 * How many amortization rows are rendered at once, and how many each "show
 * more" adds.
 *
 * Twenty-four is two years of monthly instalments — the horizon a person
 * actually reasons about — and a thirty-year mortgage is 360 rows, which is a
 * real amount of DOM for a table nobody reads to the end.
 *
 * This bounds RENDERING only. The schedule itself is generated in full and
 * every figure derived from it — total interest, payoff date, the prepayment
 * simulation — is computed over all of it, never over what is on screen.
 */
export const AMORTIZATION_VISIBLE_ROWS = 24
