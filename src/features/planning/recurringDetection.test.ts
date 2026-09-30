import { describe, expect, it } from 'vitest'
import {
  DETECTION_AMOUNT_TOLERANCE_PERCENT,
  detectRecurring,
  merchantKey,
  monthlyTotals,
  type DetectionTransaction,
} from './recurringDetection'

let seq = 0
const tx = (
  occurred_at: string,
  amount: string,
  merchant: string | null,
  over: Partial<DetectionTransaction> = {},
): DetectionTransaction => ({
  id: `t${(seq += 1)}`,
  account_id: 'acc',
  category_id: 'subs',
  merchant,
  description: null,
  amount,
  currency: 'MDL',
  occurred_at,
  ...over,
})

const TODAY = '2026-10-10'
const detect = (transactions: DetectionTransaction[], extra: Partial<Parameters<typeof detectRecurring>[0]> = {}) =>
  detectRecurring({ today: TODAY, transactions, existingRules: [], dismissedKeys: new Set(), ...extra })

const netflix = [
  tx('2026-07-05', '189.0000', 'NETFLIX.COM 4431'),
  tx('2026-08-05', '189.0000', 'Netflix.com'),
  tx('2026-09-05', '189.0000', 'NETFLIX.COM 9921'),
  tx('2026-10-05', '189.0000', 'Netflix.com'),
]

describe('merchant key', () => {
  it('ignores case, digits, punctuation and diacritics', () => {
    expect(merchantKey('NETFLIX.COM 4431')).toBe('netflix com')
    expect(merchantKey('Netflix.com')).toBe('netflix com')
    expect(merchantKey('Orange Moldova S.A.')).toBe('orange moldova s a')
    expect(merchantKey('Chirie Ștefan cel Mare')).toBe('chirie stefan cel mare')
    expect(merchantKey(null)).toBe('')
    expect(merchantKey('1234')).toBe('')
  })
})

describe('detect recurring', () => {
  it('finds a steady monthly subscription with its next expected date', () => {
    const [c] = detect(netflix)
    expect(c).toMatchObject({
      key: 'netflix com|MDL',
      label: 'Netflix.com',
      frequency: 'monthly',
      typicalAmount: '189.0000',
      monthlyEquivalent: '189.0000',
      occurrences: 4,
      lastDate: '2026-10-05',
      nextExpected: '2026-11-05',
      accountId: 'acc',
      categoryId: 'subs',
    })
  })

  it('tolerates small price changes but rejects irregular amounts', () => {
    expect(DETECTION_AMOUNT_TOLERANCE_PERCENT).toBe(10n)
    const utilities = [
      tx('2026-07-12', '500.0000', 'Apa Canal'),
      tx('2026-08-12', '540.0000', 'Apa Canal'),
      tx('2026-09-11', '520.0000', 'Apa Canal'),
    ]
    expect(detect(utilities)).toHaveLength(1)
    const groceries = [
      tx('2026-07-12', '120.0000', 'Linella'),
      tx('2026-08-12', '860.0000', 'Linella'),
      tx('2026-09-12', '300.0000', 'Linella'),
    ]
    expect(detect(groceries)).toEqual([])
  })

  it('rejects irregular intervals and too-short histories', () => {
    expect(
      detect([
        tx('2026-07-01', '50.0000', 'Cafenea'),
        tx('2026-07-19', '50.0000', 'Cafenea'),
        tx('2026-09-02', '50.0000', 'Cafenea'),
      ]),
    ).toEqual([])
    expect(detect(netflix.slice(0, 2))).toEqual([])
  })

  it('finds weekly and yearly series with their monthly equivalents', () => {
    const weekly = [
      tx('2026-09-19', '120.0000', 'Club sport'),
      tx('2026-09-26', '120.0000', 'Club sport'),
      tx('2026-10-03', '120.0000', 'Club sport'),
      tx('2026-10-10', '120.0000', 'Club sport'),
    ]
    const yearly = [tx('2025-09-20', '1200.0000', 'Domeniu web'), tx('2026-09-20', '1200.0000', 'Domeniu web')]
    const found = detect([...weekly, ...yearly])
    const byLabel = Object.fromEntries(found.map((c) => [c.label, c]))
    expect(byLabel['Club sport']).toMatchObject({ frequency: 'weekly', monthlyEquivalent: '520.0000', nextExpected: '2026-10-17' })
    expect(byLabel['Domeniu web']).toMatchObject({ frequency: 'yearly', monthlyEquivalent: '100.0000', nextExpected: '2027-09-20' })
  })

  it('drops series that stopped (no charge in the last one and a half periods)', () => {
    const cancelled = [
      tx('2026-05-05', '99.0000', 'Spotify'),
      tx('2026-06-05', '99.0000', 'Spotify'),
      tx('2026-07-05', '99.0000', 'Spotify'),
    ]
    expect(detect(cancelled)).toEqual([])
  })

  it('keeps currencies apart and counts same-day duplicates once', () => {
    const eur = netflix.map((t) => ({ ...t, id: `${t.id}e`, currency: 'EUR', amount: '9.9900' }))
    const dup = tx('2026-10-05', '189.0000', 'Netflix.com')
    const found = detect([...netflix, dup, ...eur])
    expect(found.map((c) => c.key)).toEqual(['netflix com|EUR', 'netflix com|MDL'])
    expect(found[1]!.occurrences).toBe(4)
  })

  it('skips series already covered by a rule or dismissed by the user', () => {
    expect(
      detect(netflix, { existingRules: [{ kind: 'expense', merchant: 'Netflix', description: null, currency: 'MDL' }] }),
    ).toHaveLength(1) // "netflix" ≠ "netflix com": a different merchant key
    expect(
      detect(netflix, { existingRules: [{ kind: 'expense', merchant: 'NETFLIX.COM', description: null, currency: 'MDL' }] }),
    ).toEqual([])
    expect(
      detect(netflix, { existingRules: [{ kind: 'expense', merchant: 'NETFLIX.COM', description: null, currency: 'EUR' }] }),
    ).toHaveLength(1)
    expect(detect(netflix, { dismissedKeys: new Set(['netflix com|MDL']) })).toEqual([])
  })

  it('clamps the next monthly date to the end of a shorter month', () => {
    const endOfMonth = [
      tx('2026-07-31', '300.0000', 'Internet'),
      tx('2026-08-31', '300.0000', 'Internet'),
      tx('2026-09-30', '300.0000', 'Internet'),
    ]
    expect(detect(endOfMonth)[0]!.nextExpected).toBe('2026-10-30')
  })

  it('sums monthly equivalents per currency, never across currencies', () => {
    const eur = netflix.map((t) => ({ ...t, id: `${t.id}x`, currency: 'EUR', amount: '9.9900' }))
    const rent = [
      tx('2026-08-01', '4500.0000', 'Chirie'),
      tx('2026-09-01', '4500.0000', 'Chirie'),
      tx('2026-10-01', '4500.0000', 'Chirie'),
    ]
    expect(monthlyTotals(detect([...netflix, ...eur, ...rent]))).toEqual([
      { currency: 'EUR', count: 1, monthly: '9.9900' },
      { currency: 'MDL', count: 2, monthly: '4689.0000' },
    ])
  })
})
