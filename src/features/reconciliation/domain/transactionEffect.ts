import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'

/**
 * The single source of truth (TS side) for a transaction's SIGNED effect on an
 * account. Mirrors the public.transaction_effects view exactly: on the source
 * account income/adjustment are +amount and expense/transfer are -amount; on a
 * transfer's destination account the effect is +to_amount. Exact BigInt money —
 * no float. Returns null when the transaction does not touch the account.
 */

export type TxnType = 'income' | 'expense' | 'transfer' | 'adjustment'

export interface EffectTransaction {
  type: TxnType
  account_id: string
  to_account_id: string | null
  amount: string
  to_amount: string | null
  currency: string
  to_currency: string | null
  is_archived?: boolean
}

export interface AccountEffect {
  /** Signed effect on the account (decimal string). */
  effect: string
  currency: string
}

export function effectOnAccount(txn: EffectTransaction, accountId: string): AccountEffect | null {
  if (txn.is_archived) return null // an archived transaction has no effect
  if (txn.account_id === accountId) {
    const amount = toMinorUnits(txn.amount)
    const signed =
      txn.type === 'income' || txn.type === 'adjustment' ? amount : -amount
    return { effect: fromMinorUnits(signed), currency: txn.currency }
  }
  if (txn.type === 'transfer' && txn.to_account_id === accountId && txn.to_amount != null) {
    return { effect: fromMinorUnits(toMinorUnits(txn.to_amount)), currency: txn.to_currency ?? txn.currency }
  }
  return null
}

/** Sign of a decimal money string: -1, 0 or 1 (exact, via BigInt). */
export function amountSign(value: string): -1 | 0 | 1 {
  const v = toMinorUnits(value)
  return v > 0n ? 1 : v < 0n ? -1 : 0
}
