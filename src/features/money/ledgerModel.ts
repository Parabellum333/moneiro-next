import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import { effectOnAccount } from '@/features/reconciliation/domain/transactionEffect'
import type { TransactionView } from '@/features/finance/model'
import { canShowRunningBalance } from './ledgerContract'
import type { BoundedList } from '@/features/reconciliation/queryScope'

/**
 * Premium 1.0 Gate 9b-d-a — the pure display model for the per-account ledger.
 *
 * It derives NO money of its own: every amount here is either
 * `effectOnAccount()`'s signed effect, `accounts.initial_balance`, or an exact
 * BigInt running sum of those two. No `Number()`, no `parseFloat`, no
 * `toFixed`, no float arithmetic, and no second money helper — the existing
 * `toMinorUnits`/`fromMinorUnits` pair is the only path.
 */

/** A transaction as the ledger reads it: the money columns plus the ordering
 *  key the database sorted by, so the client can replay that exact order. */
export interface LedgerTransaction extends TransactionView {
  created_at: string
}

export interface LedgerRowView {
  id: string
  /** Signed effect on THIS account, exact decimal string. */
  effect: string
  /** The currency of THIS account's leg — never the other leg's. */
  currency: string
  /** `-1`, `0` or `1`, so the view never re-derives a sign from a string. */
  direction: -1 | 0 | 1
  type: TransactionView['type']
  status: TransactionView['status']
  occurredOn: string
  createdAt: string
  description: string | null
  merchant: string | null
  categoryId: string | null
  /** Which leg of a transfer this row is, from this account's point of view. */
  transferLeg: 'source' | 'destination' | null
  /** The OTHER account of a transfer, when the caller could resolve its name. */
  counterpartyAccountId: string | null
  /**
   * Balance after this operation — present only when the whole history is
   * loaded. `null` on a truncated read, because there is no honest value.
   */
  runningBalance: string | null
}

/** Sign of an exact decimal money string, via BigInt. */
function signOf(value: string): -1 | 0 | 1 {
  const minor = toMinorUnits(value)
  return minor > 0n ? 1 : minor < 0n ? -1 : 0
}

/**
 * The chronological order the running balance must be replayed in — oldest
 * first, and total: `occurred_at`, then `created_at`, then `id`.
 *
 * This is `LEDGER_ORDER` reversed. The database returns newest-first (that is
 * what the cap must keep), and a running balance can only be built forwards
 * from the opening balance, so the model sorts a copy rather than trusting
 * either direction implicitly.
 */
function chronologically(rows: LedgerTransaction[]): LedgerTransaction[] {
  return [...rows].sort((a, b) => {
    if (a.occurred_at !== b.occurred_at) return a.occurred_at < b.occurred_at ? -1 : 1
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

export interface BuildLedgerInput {
  /** The bounded page as the service returned it — rows AND truncation. */
  list: BoundedList<LedgerTransaction>
  accountId: string
  /** `accounts.initial_balance`, the only anchor a running balance may use. */
  initialBalance: string
}

export interface LedgerView {
  rows: LedgerRowView[]
  /** Newest first — display order. */
  limit: number
  loadedCount: number
  isTruncated: boolean
  /** True when a running balance could be computed at all. */
  hasRunningBalance: boolean
  /** The opening balance, shown only alongside a complete history. */
  openingBalance: string | null
  /** The replayed final balance — for the caller to check against canonical. */
  computedFinalBalance: string | null
}

/**
 * Builds the ledger rows for one account.
 *
 * A transaction that does not touch this account contributes nothing:
 * `effectOnAccount()` returns null for it (and for every archived row), and it
 * is dropped rather than rendered with a zero.
 */
export function buildLedgerView({
  list,
  accountId,
  initialBalance,
}: BuildLedgerInput): LedgerView {
  const withRunningBalance = canShowRunningBalance(list)

  // Replayed oldest-first so each balance is the balance AFTER that operation.
  const ascending = chronologically(list.rows)
  const balanceById = new Map<string, string>()
  let running = toMinorUnits(initialBalance)

  for (const txn of ascending) {
    const effect = effectOnAccount(txn, accountId)
    if (!effect) continue
    running += toMinorUnits(effect.effect)
    balanceById.set(txn.id, fromMinorUnits(running))
  }

  const rows: LedgerRowView[] = []
  for (const txn of list.rows) {
    const effect = effectOnAccount(txn, accountId)
    if (!effect) continue
    const isTransfer = txn.type === 'transfer'
    const isDestination = isTransfer && txn.to_account_id === accountId && txn.account_id !== accountId
    rows.push({
      id: txn.id,
      effect: effect.effect,
      currency: effect.currency,
      direction: signOf(effect.effect),
      type: txn.type,
      status: txn.status,
      occurredOn: txn.occurred_at,
      createdAt: txn.created_at,
      description: txn.description,
      merchant: txn.merchant,
      categoryId: txn.category_id,
      transferLeg: isTransfer ? (isDestination ? 'destination' : 'source') : null,
      counterpartyAccountId: isTransfer
        ? isDestination
          ? txn.account_id
          : txn.to_account_id
        : null,
      runningBalance: withRunningBalance ? (balanceById.get(txn.id) ?? null) : null,
    })
  }

  return {
    rows,
    limit: list.limit,
    loadedCount: list.loadedCount,
    isTruncated: list.isTruncated,
    hasRunningBalance: withRunningBalance,
    openingBalance: withRunningBalance ? initialBalance : null,
    computedFinalBalance: withRunningBalance ? fromMinorUnits(running) : null,
  }
}

/**
 * Whether the replayed history agrees with the authority.
 *
 * Returns `null` when there is nothing to compare (truncated read, or no
 * canonical balance yet) — deliberately not `false`, so "not checked" can
 * never be reported as "checked and equal". Compared in minor units, so
 * `8120.00` and `8120.0000` are the same number rather than different strings.
 */
export function balanceMatchesCanonical(
  view: Pick<LedgerView, 'computedFinalBalance'>,
  canonicalBalance: string | null | undefined,
): boolean | null {
  if (view.computedFinalBalance === null || canonicalBalance == null) return null
  return toMinorUnits(view.computedFinalBalance) === toMinorUnits(canonicalBalance)
}
