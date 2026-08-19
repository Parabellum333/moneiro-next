/**
 * Premium 1.0 Gate 9b-d-a — the per-account ledger contract.
 *
 * The ledger answers one question: *which operations changed THIS account's
 * balance, and by how much?* It derives no money of its own. Every figure it
 * shows comes from an existing authority:
 *
 *  - the signed effect of a transaction on an account — `effectOnAccount()`,
 *    which mirrors the `public.transaction_effects` view exactly;
 *  - the account's opening balance — `accounts.initial_balance`;
 *  - the account's current balance — the `public.account_balances` view,
 *    already surfaced as `AccountView.balance`.
 *
 * ## The invariant this page rests on
 *
 * `account_balances` computes, per account:
 *
 *     balance = initial_balance + Σ signed effect of every NON-ARCHIVED
 *               transaction touching the account
 *
 * with the sign table `income/adjustment → +amount`, `expense → -amount`,
 * `transfer` → `-amount` on the source account and `+to_amount` on the
 * destination. That is character-for-character what `effectOnAccount()` does.
 * The ledger therefore does not recompute the balance — it REPLAYS the same
 * sum and asserts that its own final figure equals the canonical one. The
 * formula is not touched, extended or reinterpreted anywhere in this gate.
 *
 * ## The transaction matrix, as it really behaves
 *
 * | Type                        | On `account_id`      | On `to_account_id` | Times it appears in ONE account's ledger |
 * | --------------------------- | -------------------- | ------------------ | ---------------------------------------- |
 * | `income`                    | `+amount`            | —                  | once                                     |
 * | `expense`                   | `-amount`            | —                  | once                                     |
 * | `adjustment`                | `+amount` (may be negative) | —           | once                                     |
 * | `transfer`, source leg      | `-amount`            | —                  | once                                     |
 * | `transfer`, destination leg | —                    | `+to_amount`       | once                                     |
 * | archived (any type)         | no effect            | no effect          | never — `effectOnAccount()` returns null |
 *
 * A transfer is ONE row in `transactions` that touches TWO accounts. On a
 * single account's ledger it therefore appears exactly once, carrying that
 * account's own leg. A transfer between two accounts of the same household
 * appears in both ledgers — once each, never twice in either.
 *
 * There is no separate `debt payment`, `interest` or `fee` transaction type:
 * `transactions.type` is exactly `income | expense | transfer | adjustment`.
 * Paying a card is a `transfer` from the bank account to the card (the card's
 * leg is `+to_amount`, which reduces the debt, because a liability balance is
 * negative). Interest and fees are recorded as `expense` or `adjustment`.
 * The ledger needs no special case for any of them — the sign table already
 * covers them.
 *
 * `status` (`pending` / `cleared`) does NOT change the effect: the balance
 * view sums pending transactions too. The ledger shows the status as
 * information, never as a filter.
 */

/**
 * The per-account read cap.
 *
 * The same canonical 100 the household-wide `listTransactions()` already
 * applies (`TRANSACTIONS_QUERY_LIMIT`). The audit found no contractual reason
 * for a different number here: this is the same kind of list, read for one
 * screen, and a second, larger cap would only invite the two to drift.
 *
 * Requested as `limit + 1` so truncation is MEASURED by a sentinel row rather
 * than guessed from `rows.length === limit`.
 */
export const LEDGER_QUERY_LIMIT = 100

/**
 * The deterministic order, newest first, applied by the DATABASE.
 *
 * `occurred_at` alone is not a total order — several transactions can share a
 * day — and `created_at` can collide too (an import writes a batch in one
 * statement). `id` is the last tiebreaker, so the same data always produces
 * the same page and the same running balance. Without it, two rows on the same
 * instant could swap between reads and silently change which one the sentinel
 * cut off.
 */
export const LEDGER_ORDER = [
  { column: 'occurred_at', ascending: false },
  { column: 'created_at', ascending: false },
  { column: 'id', ascending: false },
] as const

/**
 * When a running balance may be shown — the owner's approved rule.
 *
 * A running balance is only true if it starts from a known point. The only
 * known point available without a new view or RPC is `initial_balance`, which
 * is the start of the account's WHOLE history. So:
 *
 *  - complete history loaded → replay from `initial_balance` forward; the last
 *    figure must equal the canonical balance;
 *  - truncated → NO running balance at all.
 *
 * Working backwards from the current balance over a partial history would
 * produce numbers that look authoritative and are not: every row before the
 * cut is missing, so the earliest "balance" in view would be wrong by exactly
 * the unseen tail. A balance anchor (a stored per-date checkpoint) would fix
 * that properly and is explicitly OUT of Gate 9b-d — it needs a view or RPC
 * this gate may not create.
 */
export function canShowRunningBalance(list: { isTruncated: boolean }): boolean {
  return !list.isTruncated
}
