/**
 * Micro-etapa 5B.1 — turns a database refusal into an i18n key.
 *
 * The guards that protect edit/archive live in the database (they are the only
 * place a rule cannot be bypassed), so the UI has to explain, in the user's
 * language, WHY something was refused. These are the exact, stable strings the
 * triggers raise — writeErrors.test.ts pins the mapping, so editing a migration
 * message without updating this file fails the suite loudly.
 *
 * Anything unrecognised falls back to the generic save error; a raw Postgres
 * message is never shown to the user and never logged.
 */
export const GENERIC_WRITE_ERROR = 'common:saveError'

const MESSAGE_KEYS: readonly (readonly [string, string])[] = [
  // Ownership guards (20260725120000_transaction_edit_and_category_guards.sql)
  ['this transaction belongs to a receipt', 'money:txn.lockedReceipt'],
  ['this transaction belongs to a debt payment', 'money:txn.lockedDebtPayment'],
  ['this transaction belongs to an interest event', 'money:txn.lockedInterest'],
  ['this transaction paid a scheduled bill', 'money:txn.lockedRecurring'],
  ['restore the transaction accounts first', 'money:txn.restoreAccountsFirst'],
  ['the category does not match the transaction type', 'money:txn.categoryKindMismatch'],
  // Reconciliation lock (20260723180535_reconciliation_engine.sql)
  ['a reconciled transaction cannot change type, date or archived state', 'money:txn.lockedReconciled'],
  ['a reconciled transaction cannot change its amount, currency or account', 'money:txn.lockedReconciled'],
  ['a reconciled transfer cannot change its destination amount, currency or account', 'money:txn.lockedReconciled'],
  // Category guards
  ['a system category cannot be renamed or archived', 'money:categoryManager.systemLocked'],
  ['a category key, kind and default flag are immutable', 'money:categoryManager.systemLocked'],
]

/** Postgres unique-violation — a household already has a category by that name. */
const UNIQUE_VIOLATION = '23505'

function textOf(error: unknown): string {
  if (!error) return ''
  if (typeof error === 'string') return error
  const e = error as { message?: unknown; details?: unknown }
  return `${typeof e.message === 'string' ? e.message : ''} ${typeof e.details === 'string' ? e.details : ''}`
}

/**
 * Maps a Supabase/Postgres error to a translation key. `duplicateKey` lets a
 * caller name the field a unique violation refers to (categories are the only
 * current user-facing unique constraint).
 */
export function errorKeyFor(error: unknown, duplicateKey = GENERIC_WRITE_ERROR): string {
  const code = (error as { code?: unknown } | null)?.code
  if (code === UNIQUE_VIOLATION) return duplicateKey

  const text = textOf(error)
  for (const [needle, key] of MESSAGE_KEYS) {
    if (text.includes(needle)) return key
  }
  return GENERIC_WRITE_ERROR
}
