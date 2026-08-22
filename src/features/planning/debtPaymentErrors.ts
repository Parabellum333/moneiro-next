/**
 * Premium 1.0 Gate 11-b — turning a refusal into something a person can read.
 *
 * `archive_debt_payment` and `restore_debt_payment` refuse for four different,
 * specific reasons, each of them a real statement about the debt:
 *
 *   * the payments after this one are still active;
 *   * the payments before this one are still reversed;
 *   * putting this one back would repay more than is owed;
 *   * one of its transactions is frozen by a completed reconciliation.
 *
 * Before this gate the reverse control swallowed all of them: `archive.mutate(id)`
 * with no `onError`, so the most likely refusal — wrong order — produced a
 * click that did nothing and explained nothing (F-11-2).
 *
 * The messages matched below are asserted verbatim in
 * `supabase/tests/debt_payment_restore.test.sql`, so a reworded exception
 * breaks that suite rather than silently degrading every one of these to the
 * generic fallback.
 */

/** i18n keys, so the caller translates and this module stays pure. */
export const DEBT_PAYMENT_ERROR_KEYS = {
  reverseOrder: 'debts:debtPay.err.reverseOrder',
  restoreOrder: 'debts:debtPay.err.restoreOrder',
  overpay: 'debts:debtPay.err.overpay',
  reconciled: 'debts:debtPay.err.reconciled',
  notWritable: 'debts:debtPay.err.notWritable',
  generic: 'common:saveError',
} as const

export type DebtPaymentErrorKey =
  (typeof DEBT_PAYMENT_ERROR_KEYS)[keyof typeof DEBT_PAYMENT_ERROR_KEYS]

/**
 * The database's message, in the order it is checked.
 *
 * Ordered longest-intent-first so a message containing two of these words
 * cannot be classified by whichever `includes` happened to run first.
 */
const MATCHERS: ReadonlyArray<readonly [string, DebtPaymentErrorKey]> = [
  ['reverse the later payments first', DEBT_PAYMENT_ERROR_KEYS.reverseOrder],
  ['restore the earlier payments first', DEBT_PAYMENT_ERROR_KEYS.restoreOrder],
  ['would overpay the debt', DEBT_PAYMENT_ERROR_KEYS.overpay],
  ['completed reconciliation', DEBT_PAYMENT_ERROR_KEYS.reconciled],
  ['not a writable member', DEBT_PAYMENT_ERROR_KEYS.notWritable],
]

/**
 * Which message to show for a failed reverse or restore.
 *
 * Falls back to the generic save error rather than surfacing a raw database
 * string: an untranslated SQLSTATE is not an explanation, and a message we did
 * not write is not one we can promise is safe to display.
 */
export function debtPaymentErrorKey(error: unknown): DebtPaymentErrorKey {
  const message =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message: unknown }).message)
      : ''
  const haystack = message.toLowerCase()
  for (const [needle, key] of MATCHERS) {
    if (haystack.includes(needle)) return key
  }
  return DEBT_PAYMENT_ERROR_KEYS.generic
}
