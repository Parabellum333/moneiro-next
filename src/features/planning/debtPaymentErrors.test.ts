import { describe, expect, it } from 'vitest'
import { DEBT_PAYMENT_ERROR_KEYS, debtPaymentErrorKey } from './debtPaymentErrors'

/**
 * Premium 1.0 Gate 11-b — F-11-2.
 *
 * The reverse control used to be `archive.mutate(id)` with no `onError`, so
 * the database's most likely refusal — "reverse the later payments first" —
 * produced a click that did nothing and said nothing. This module is what
 * turns each refusal into copy, and these are the strings it has to recognise.
 *
 * Every message below is raised verbatim by the migration and asserted verbatim
 * in `supabase/tests/debt_payment_restore.test.sql`, so the two ends cannot
 * drift apart silently: rewording an exception breaks that suite, and losing a
 * match here drops the message to the generic fallback, which this file
 * catches.
 */
const err = (message: string) => ({ message })

describe('the four refusals a person needs explained', () => {
  it('recognises the reverse-order refusal', () => {
    expect(debtPaymentErrorKey(err('reverse the later payments first'))).toBe(
      DEBT_PAYMENT_ERROR_KEYS.reverseOrder,
    )
  })

  it('recognises the restore-order refusal', () => {
    expect(debtPaymentErrorKey(err('restore the earlier payments first'))).toBe(
      DEBT_PAYMENT_ERROR_KEYS.restoreOrder,
    )
  })

  it('recognises the overpay refusal', () => {
    expect(debtPaymentErrorKey(err('restoring this payment would overpay the debt'))).toBe(
      DEBT_PAYMENT_ERROR_KEYS.overpay,
    )
  })

  it('recognises the reconciliation lock', () => {
    expect(
      debtPaymentErrorKey(err('this payment is part of a completed reconciliation')),
    ).toBe(DEBT_PAYMENT_ERROR_KEYS.reconciled)
  })

  it('recognises a permission refusal', () => {
    expect(debtPaymentErrorKey(err('not a writable member of this household'))).toBe(
      DEBT_PAYMENT_ERROR_KEYS.notWritable,
    )
  })

  it('tells the reverse and restore order refusals apart', () => {
    // They differ by two words and mean opposite things, so a loose `includes`
    // on "payments first" would classify both the same way.
    expect(debtPaymentErrorKey(err('reverse the later payments first'))).not.toBe(
      debtPaymentErrorKey(err('restore the earlier payments first')),
    )
  })
})

describe('anything else falls back rather than leaking', () => {
  it.each([
    ['an unrecognised database message', err('deadlock detected')],
    ['an empty message', err('')],
    ['a plain Error', new Error('network request failed')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'boom'],
    ['an object with no message', { code: '55000' }],
  ])('%s falls back to the generic save error', (_label, input) => {
    expect(debtPaymentErrorKey(input)).toBe(DEBT_PAYMENT_ERROR_KEYS.generic)
  })

  it('never returns a raw database string', () => {
    const key = debtPaymentErrorKey(err('some internal detail nobody should read'))
    expect(key).not.toContain('internal detail')
    expect(Object.values(DEBT_PAYMENT_ERROR_KEYS)).toContain(key)
  })
})

describe('matching is not fooled by case or surrounding text', () => {
  it('matches inside a longer PostgREST message', () => {
    expect(
      debtPaymentErrorKey(
        err('P0001: restoring this payment would overpay the debt (SQLSTATE 55000)'),
      ),
    ).toBe(DEBT_PAYMENT_ERROR_KEYS.overpay)
  })

  it('matches regardless of capitalisation', () => {
    expect(debtPaymentErrorKey(err('Reverse The Later Payments First'))).toBe(
      DEBT_PAYMENT_ERROR_KEYS.reverseOrder,
    )
  })
})

describe('every key is a real i18n key', () => {
  it('is namespaced and resolvable', () => {
    for (const key of Object.values(DEBT_PAYMENT_ERROR_KEYS)) {
      expect(key).toMatch(/^[a-z]+:[A-Za-z.]+$/)
    }
  })
})
