import { sumAmounts } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'
import type { BillItem } from '@/features/planning/useSafeToSpend'

/**
 * Premium 1.0 Gate 8a — the pure, testable derivations behind the Today
 * dashboard. Nothing here computes Safe-to-Spend: `safeToSpend.ts` stays the
 * single source of that calculation and Today only ever consumes its result
 * (see docs/today-dashboard.md § "Financial contract").
 *
 * Money never leaves the exact decimal-string domain: totals go through
 * `sumAmounts` (BigInt), never `Number`. Currencies are never mixed — every
 * total below is scoped to exactly one currency code.
 */

/**
 * How many transactions Today shows.
 *
 * Gate 9b-e-f-b — this is now also the QUERY bound, not just a display slice:
 * `useTodayTransactions()` asks `list_transactions_page` for exactly this many
 * rows plus one sentinel, so the six rows on screen are the six the database
 * chose under a total order, and "older ones exist" is measured rather than
 * inferred from an array length. Before this gate the query fetched the newest
 * 100 rows of the household and Today sliced six off the front.
 */
export const RECENT_TRANSACTIONS_LIMIT = 6

/** How many upcoming obligations Today shows. The underlying set is already
 *  bounded by the Safe-to-Spend horizon (next income, else today + 30 days). */
export const OBLIGATIONS_LIMIT = 5

/** Exact per-currency totals. Two different account filters, never summed
 *  together and never converted between currencies. */
export interface CurrencyTotals {
  currency: string
  /** Sum of signed balances of accounts flagged `include_in_net_worth`. */
  netWorth: string
  /** Number of accounts contributing to `netWorth`. */
  netWorthAccounts: number
  /** Sum of balances of non-liability accounts flagged `available_for_spending`. */
  available: string
  /** Number of accounts contributing to `available`. */
  availableAccounts: number
}

/**
 * Groups active accounts per currency. A currency row exists when at least one
 * active account uses it and takes part in either total; a currency that only
 * has excluded accounts produces no row rather than a misleading zero.
 *
 * Sorted by currency code so the rendered order is deterministic regardless of
 * the order the accounts arrive in.
 */
export function currencyTotalsFor(accounts: AccountView[]): CurrencyTotals[] {
  const active = accounts.filter((a) => !a.is_archived)
  const currencies = Array.from(new Set(active.map((a) => a.currency))).sort()

  return currencies.flatMap((currency) => {
    const inCurrency = active.filter((a) => a.currency === currency)
    const netAccounts = inCurrency.filter((a) => a.include_in_net_worth)
    const availableAccounts = inCurrency.filter(
      (a) => a.available_for_spending && !a.is_liability,
    )
    if (netAccounts.length === 0 && availableAccounts.length === 0) return []
    return [
      {
        currency,
        netWorth: sumAmounts(netAccounts.map((a) => a.balance)),
        netWorthAccounts: netAccounts.length,
        available: sumAmounts(availableAccounts.map((a) => a.balance)),
        availableAccounts: availableAccounts.length,
      },
    ]
  })
}

/** One upcoming obligation, in the currency of the rule that produced it. */
export interface TodayObligation {
  id: string
  merchant: string | null
  categoryId: string | null
  dueDate: string
  amount: string
  currency: string
  /**
   * `true` only when the occurrence's own effective status is `overdue` —
   * i.e. an open, planned occurrence whose due date is before the household's
   * "today" (`effectiveOccurrenceStatus`, planning/model.ts). Never inferred
   * from anything else.
   */
  isOverdue: boolean
}

export interface ObligationsSlice {
  items: TodayObligation[]
  /** How many obligations exist in the horizon, before the display cap. */
  total: number
  truncated: boolean
}

/**
 * Takes the already-horizon-bounded bill list `useSafeToSpend()` composes and
 * turns it into the display slice, ordered by due date then occurrence id so
 * two bills on the same day never swap places between renders.
 */
export function obligationsFrom(
  bills: BillItem[],
  limit: number = OBLIGATIONS_LIMIT,
): ObligationsSlice {
  const sorted = [...bills].sort((a, b) => {
    if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1
    return a.occurrenceId < b.occurrenceId ? -1 : a.occurrenceId > b.occurrenceId ? 1 : 0
  })
  return {
    items: sorted.slice(0, limit).map((b) => ({
      id: b.occurrenceId,
      merchant: b.merchant,
      categoryId: b.categoryId,
      dueDate: b.dueDate,
      amount: b.amount,
      currency: b.currency,
      isOverdue: b.status === 'overdue',
    })),
    total: sorted.length,
    truncated: sorted.length > limit,
  }
}
