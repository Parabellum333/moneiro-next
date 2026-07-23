import { describe, expect, it } from 'vitest'
import { amountSign, effectOnAccount } from './transactionEffect'
import type { EffectTransaction } from './transactionEffect'

function txn(over: Partial<EffectTransaction>): EffectTransaction {
  return {
    type: 'income',
    account_id: 'A',
    to_account_id: null,
    amount: '100',
    to_amount: null,
    currency: 'RON',
    to_currency: null,
    ...over,
  }
}

describe('effectOnAccount', () => {
  it('asset income is +amount', () => {
    expect(effectOnAccount(txn({ type: 'income', amount: '100' }), 'A')).toEqual({ effect: '100.0000', currency: 'RON' })
  })
  it('asset expense is -amount', () => {
    expect(effectOnAccount(txn({ type: 'expense', amount: '30' }), 'A')).toEqual({ effect: '-30.0000', currency: 'RON' })
  })
  it('a liability charge (expense) is -amount (debt grows)', () => {
    expect(effectOnAccount(txn({ type: 'expense', amount: '80', account_id: 'CARD' }), 'CARD')?.effect).toBe('-80.0000')
  })
  it('an adjustment is +amount (can be negative)', () => {
    expect(effectOnAccount(txn({ type: 'adjustment', amount: '-15' }), 'A')?.effect).toBe('-15.0000')
  })

  it('a transfer affects both accounts (source -amount, destination +to_amount)', () => {
    const t = txn({ type: 'transfer', account_id: 'SRC', amount: '100', to_account_id: 'DST', to_amount: '100', to_currency: 'RON' })
    expect(effectOnAccount(t, 'SRC')).toEqual({ effect: '-100.0000', currency: 'RON' })
    expect(effectOnAccount(t, 'DST')).toEqual({ effect: '100.0000', currency: 'RON' })
  })

  it('a liability payment (transfer to the card) reduces the debt on the card', () => {
    const t = txn({ type: 'transfer', account_id: 'BANK', amount: '200', to_account_id: 'CARD', to_amount: '200', to_currency: 'RON' })
    expect(effectOnAccount(t, 'CARD')?.effect).toBe('200.0000') // debt reduced
    expect(effectOnAccount(t, 'BANK')?.effect).toBe('-200.0000')
  })

  it('a cross-currency transfer uses each leg currency', () => {
    const t = txn({ type: 'transfer', account_id: 'EUR', amount: '100', currency: 'EUR', to_account_id: 'RON', to_amount: '500', to_currency: 'RON' })
    expect(effectOnAccount(t, 'EUR')).toEqual({ effect: '-100.0000', currency: 'EUR' })
    expect(effectOnAccount(t, 'RON')).toEqual({ effect: '500.0000', currency: 'RON' })
  })

  it('an archived transaction has no effect', () => {
    expect(effectOnAccount(txn({ is_archived: true }), 'A')).toBeNull()
  })
  it('returns null when the account is not touched', () => {
    expect(effectOnAccount(txn({ account_id: 'A' }), 'Z')).toBeNull()
  })
})

describe('amountSign', () => {
  it('returns -1, 0, 1 exactly', () => {
    expect(amountSign('10')).toBe(1)
    expect(amountSign('0')).toBe(0)
    expect(amountSign('-0.0001')).toBe(-1)
  })
})
