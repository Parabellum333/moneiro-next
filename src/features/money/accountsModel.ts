import { fromMinorUnits, sumAmounts, toMinorUnits } from '@/features/finance/money'
import type { AccountView } from '@/features/finance/model'

/**
 * Premium 1.0 Gate 9a — the pure account derivations Money's list needs.
 *
 * Money stays in the exact decimal-string domain throughout (BigInt via
 * `sumAmounts`/`toMinorUnits`); nothing here converts between currencies, and
 * no total ever spans more than one currency code.
 */

/**
 * The amount to SHOW for an account. A liability's stored balance is negative
 * (money owed); the list has always displayed the owed magnitude instead, and
 * that semantics is preserved exactly — this only moves the existing rule out
 * of the page component so it can be tested and reused.
 */
export function displayBalanceFor(account: AccountView): string {
  if (!account.is_liability) return account.balance
  const minor = toMinorUnits(account.balance)
  return minor < 0n ? fromMinorUnits(-minor) : account.balance
}

export interface CurrencyTotal {
  currency: string
  /** Sum of signed balances of active accounts flagged `include_in_net_worth`. */
  netWorth: string
  accounts: number
}

/**
 * Per-currency net-worth totals over ACTIVE accounts, sorted by currency code
 * so the rendered order never depends on the order rows arrived in.
 *
 * A currency with no net-worth accounts produces no row rather than a
 * misleading zero, and there is deliberately no cross-currency grand total.
 */
export function totalsByCurrency(accounts: AccountView[]): CurrencyTotal[] {
  const counted = accounts.filter((a) => !a.is_archived && a.include_in_net_worth)
  const currencies = [...new Set(counted.map((a) => a.currency))].sort()
  return currencies.map((currency) => {
    const rows = counted.filter((a) => a.currency === currency)
    return {
      currency,
      netWorth: sumAmounts(rows.map((a) => a.balance)),
      accounts: rows.length,
    }
  })
}
