import { describe, expect, it } from 'vitest'
import {
  amountToKeypad,
  MAX_INTEGER_DIGITS,
  RECENT_CATEGORY_LIMIT,
  isReadyAmount,
  orderCategories,
  pressKey,
  readRecent,
  recordRecent,
} from './quickEntry'
import type { PadKey } from './quickEntry'

const type = (keys: PadKey[], maxDecimals = 2) => keys.reduce((v, k) => pressKey(v, k, maxDecimals), '')

describe('amount keypad', () => {
  it('builds canonical decimal strings', () => {
    expect(type(['1', '2', '.', '5'])).toBe('12.5')
    expect(type(['.', '5'])).toBe('0.5')
    expect(type(['0', '0', '7'])).toBe('7')
    expect(type(['3', '.', '.', '1'])).toBe('3.1')
  })

  it('caps decimals by currency and integer length', () => {
    expect(type(['1', '.', '2', '3', '4'])).toBe('1.23')
    expect(type(['1', '.', '5'], 0)).toBe('15')
    expect(type(Array.from({ length: MAX_INTEGER_DIGITS + 3 }, () => '9' as PadKey))).toHaveLength(MAX_INTEGER_DIGITS)
  })

  it('deletes with backspace and knows when an amount is ready', () => {
    expect(pressKey('12.5', 'back')).toBe('12.')
    expect(pressKey('', 'back')).toBe('')
    expect(isReadyAmount('12.5')).toBe(true)
    expect(isReadyAmount('0.05')).toBe(true)
    expect(isReadyAmount('0')).toBe(false)
    expect(isReadyAmount('0.')).toBe(false)
    expect(isReadyAmount('')).toBe(false)
  })
})

describe('recent choices', () => {
  const memory = () => {
    const data = new Map<string, string>()
    return { data, storage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) } }
  }

  it('remembers the last account and moves categories to the front', () => {
    const { storage } = memory()
    recordRecent('h1', { accountId: 'a1', categoryId: 'food' }, storage)
    recordRecent('h1', { accountId: 'a2', categoryId: 'fuel' }, storage)
    recordRecent('h1', { accountId: 'a2', categoryId: 'food' }, storage)
    expect(readRecent('h1', storage)).toEqual({ accountId: 'a2', categoryIds: ['food', 'fuel'] })
    expect(readRecent('h2', storage)).toEqual({ accountId: null, categoryIds: [] })
  })

  it('keeps at most the limit and survives bad stored data', () => {
    const { data, storage } = memory()
    for (let i = 0; i < RECENT_CATEGORY_LIMIT + 3; i += 1) {
      recordRecent('h1', { accountId: 'a', categoryId: `c${i}` }, storage)
    }
    expect(readRecent('h1', storage).categoryIds).toHaveLength(RECENT_CATEGORY_LIMIT)
    data.set('moneiro.quick-entry.v1.h3', '{broken')
    expect(readRecent('h3', storage)).toEqual({ accountId: null, categoryIds: [] })
    expect(readRecent('h1', null)).toEqual({ accountId: null, categoryIds: [] })
  })

  it('orders recent categories first and drops ones no longer offered', () => {
    const cats = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect(orderCategories(cats, ['c', 'gone', 'a']).map((c) => c.id)).toEqual(['c', 'a', 'b'])
  })
})

describe('template amounts on the keypad (Track C, CI-C6)', () => {
  it('drops trailing zeros and respects currency decimals', () => {
    expect(amountToKeypad('45.5000')).toBe('45.5')
    expect(amountToKeypad('120.0000')).toBe('120')
    expect(amountToKeypad('0.0500')).toBe('0.05')
    expect(amountToKeypad('980.0000', 0)).toBe('980')
    expect(amountToKeypad('00012.3400')).toBe('12.34')
  })
})
