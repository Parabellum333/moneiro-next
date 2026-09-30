import { describe, expect, it } from 'vitest'

import enCommon from '@/i18n/locales/en/common'
import enMoney from '@/i18n/locales/en/money'

import { errorKeyFor, GENERIC_WRITE_ERROR } from './writeErrors'

/**
 * Micro-etapa 5B.1 — the guards live in the database, so the ONLY contract
 * between a migration and the UI is the exact text the trigger raises. These
 * strings are copied verbatim from:
 *   - supabase/migrations/20260725120000_transaction_edit_and_category_guards.sql
 *   - supabase/migrations/20260723180535_reconciliation_engine.sql
 * If a migration is reworded without updating writeErrors.ts, this table fails.
 */
const DB_MESSAGES: readonly (readonly [string, string])[] = [
  ['this transaction belongs to a receipt', 'money:txn.lockedReceipt'],
  ['this transaction belongs to a debt payment', 'money:txn.lockedDebtPayment'],
  ['this transaction belongs to an interest event', 'money:txn.lockedInterest'],
  ['this transaction paid a scheduled bill', 'money:txn.lockedRecurring'],
  ['restore the transaction accounts first', 'money:txn.restoreAccountsFirst'],
  ['the category does not match the transaction type', 'money:txn.categoryKindMismatch'],
  ['a reconciled transaction cannot change type, date or archived state', 'money:txn.lockedReconciled'],
  ['a reconciled transaction cannot change its amount, currency or account', 'money:txn.lockedReconciled'],
  [
    'a reconciled transfer cannot change its destination amount, currency or account',
    'money:txn.lockedReconciled',
  ],
  ['a system category cannot be renamed or archived', 'money:categoryManager.systemLocked'],
  ['a category key, kind and default flag are immutable', 'money:categoryManager.systemLocked'],
]

/** Shape of a PostgrestError as supabase-js hands it to an onError callback. */
function pgError(message: string, code = 'P0001') {
  return { message, details: null, hint: null, code }
}

const BUNDLES: Record<string, unknown> = { money: enMoney, common: enCommon }

/** Walks `ns:a.b.c` through the real EN bundles; undefined means "would ship a raw key". */
function lookup(key: string): unknown {
  const separator = key.indexOf(':')
  if (separator === -1) return undefined
  const namespace = key.slice(0, separator)
  const path = key.slice(separator + 1)
  let node: unknown = BUNDLES[namespace]
  for (const segment of path.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined
    node = (node as Record<string, unknown>)[segment]
  }
  return node
}

describe('errorKeyFor — database message mapping', () => {
  it.each(DB_MESSAGES)('maps %j to %s', (message, expected) => {
    expect(errorKeyFor(pgError(message))).toBe(expected)
  })

  it('still matches when Postgres wraps the message in extra context', () => {
    expect(
      errorKeyFor(pgError('failed to run statement: this transaction belongs to a receipt (SQLSTATE P0001)')),
    ).toBe('money:txn.lockedReceipt')
  })

  it('reads the details field too, not only message', () => {
    expect(
      errorKeyFor({
        message: 'new row violates check',
        details: 'a system category cannot be renamed or archived',
        hint: null,
        code: 'P0001',
      }),
    ).toBe('money:categoryManager.systemLocked')
  })

  it('accepts a bare string error', () => {
    expect(errorKeyFor('this transaction paid a scheduled bill')).toBe('money:txn.lockedRecurring')
  })

  it('accepts a real Error instance', () => {
    expect(errorKeyFor(new Error('this transaction belongs to an interest event'))).toBe(
      'money:txn.lockedInterest',
    )
  })
})

describe('errorKeyFor — unique violation', () => {
  it('returns the caller-supplied duplicate key for a 23505', () => {
    expect(errorKeyFor(pgError('duplicate key value violates unique constraint', '23505'), 'money:categoryManager.duplicate')).toBe(
      'money:categoryManager.duplicate',
    )
  })

  it('prefers the 23505 code over any message match', () => {
    expect(
      errorKeyFor(
        pgError('a system category cannot be renamed or archived', '23505'),
        'money:categoryManager.duplicate',
      ),
    ).toBe('money:categoryManager.duplicate')
  })

  it('falls back to the generic error when no duplicate key is supplied', () => {
    expect(errorKeyFor(pgError('duplicate key value violates unique constraint', '23505'))).toBe(
      GENERIC_WRITE_ERROR,
    )
  })

  it('does not treat a different Postgres code as a duplicate', () => {
    expect(errorKeyFor(pgError('null value in column violates not-null constraint', '23502'), 'money:categoryManager.duplicate')).toBe(
      GENERIC_WRITE_ERROR,
    )
  })
})

describe('errorKeyFor — fallback and hostile input', () => {
  it('falls back to the generic save error for an unrecognised message', () => {
    expect(errorKeyFor(pgError('permission denied for table transactions', '42501'))).toBe('common:saveError')
    expect(GENERIC_WRITE_ERROR).toBe('common:saveError')
  })

  it('never leaks the raw database text', () => {
    const raw = 'permission denied for table transactions'
    expect(errorKeyFor(pgError(raw, '42501'))).not.toContain(raw)
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty string', ''],
    ['plain string', 'boom'],
    ['empty object', {}],
    ['number', 500],
    ['non-string message', { message: 42, details: [1, 2] }],
    ['message-less object', { code: 'P0001' }],
  ])('does not throw for %s', (_label, input) => {
    expect(() => errorKeyFor(input)).not.toThrow()
    expect(errorKeyFor(input)).toBe(GENERIC_WRITE_ERROR)
  })
})

/**
 * The point of this block: a typo in a translation key is invisible at runtime
 * (i18next renders the raw key), so EVERY key writeErrors can return is walked
 * against the real EN bundles — no exceptions. This is what caught the original
 * mis-namespaced `money:categories.systemLocked` (that object holds the seeded
 * category LABELS; the message lives under `money:categoryManager`).
 */
const TRANSLATED_KEYS = [
  ...new Set(DB_MESSAGES.map(([, key]) => key)),
  GENERIC_WRITE_ERROR,
  // The duplicate key CategoriesPage passes in for a 23505.
  'money:categoryManager.duplicate',
]

describe('errorKeyFor — returned keys exist in the EN bundle', () => {
  it.each(TRANSLATED_KEYS)('%s resolves to a real string', (key) => {
    const value = lookup(key)
    expect(typeof value).toBe('string')
    expect(value).not.toBe('')
  })

  it('the lookup helper actually detects a missing key', () => {
    expect(lookup('money:txn.thisKeyDoesNotExist')).toBeUndefined()
    expect(lookup('nope:whatever')).toBeUndefined()
  })
})
