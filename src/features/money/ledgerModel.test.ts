import { describe, expect, it } from 'vitest'
import { bounded } from '@/features/reconciliation/queryScope'
import { balanceMatchesCanonical, buildLedgerView } from './ledgerModel'
import type { LedgerTransaction } from './ledgerModel'

/**
 * Premium 1.0 Gate 9b-d-a — the ledger's arithmetic.
 *
 * The whole page rests on one claim: replaying `initial_balance` plus every
 * signed effect reproduces the balance the database already publishes. These
 * tests are that claim, executed — including the cases where a float would
 * quietly disagree.
 */

const ACCOUNT = 'acc-1'
const OTHER = 'acc-2'

function txn(over: Partial<LedgerTransaction> = {}): LedgerTransaction {
  return {
    id: 'tx-1',
    type: 'expense',
    status: 'cleared',
    source: 'manual',
    account_id: ACCOUNT,
    category_id: null,
    amount: '10.0000',
    currency: 'RON',
    to_account_id: null,
    to_amount: null,
    to_currency: null,
    merchant: null,
    description: null,
    occurred_at: '2026-03-01',
    created_at: '2026-03-01T00:00:00.000Z',
    base_amount: null,
    is_archived: false,
    ...over,
  }
}

const view = (rows: LedgerTransaction[], initialBalance = '0.0000', limit = 100) =>
  buildLedgerView({ list: bounded(rows, limit), accountId: ACCOUNT, initialBalance })

describe('buildLedgerView — the signed effect of each type', () => {
  it('income increases the balance', () => {
    const built = view([txn({ type: 'income', amount: '100.0000' })])
    expect(built.rows[0]?.effect).toBe('100.0000')
    expect(built.rows[0]?.direction).toBe(1)
  })

  it('expense decreases it', () => {
    const built = view([txn({ type: 'expense', amount: '30.0000' })])
    expect(built.rows[0]?.effect).toBe('-30.0000')
    expect(built.rows[0]?.direction).toBe(-1)
  })

  it('an adjustment carries its own sign, including a negative one', () => {
    expect(view([txn({ type: 'adjustment', amount: '-15.0000' })]).rows[0]?.effect).toBe('-15.0000')
    expect(view([txn({ type: 'adjustment', amount: '15.0000' })]).rows[0]?.effect).toBe('15.0000')
  })

  it('a zero-effect row reports direction 0, not a guess', () => {
    expect(view([txn({ type: 'adjustment', amount: '0.0000' })]).rows[0]?.direction).toBe(0)
  })

  it('an archived transaction is not in the ledger at all', () => {
    expect(view([txn({ is_archived: true })]).rows).toHaveLength(0)
  })

  it('a transaction that does not touch this account is dropped, not zeroed', () => {
    expect(view([txn({ account_id: OTHER })]).rows).toHaveLength(0)
  })
})

describe('buildLedgerView — a transfer is one row per account, with its OWN leg', () => {
  const transfer = txn({
    id: 'tx-transfer',
    type: 'transfer',
    account_id: ACCOUNT,
    to_account_id: OTHER,
    amount: '500.0000',
    currency: 'RON',
    to_amount: '100.0000',
    to_currency: 'EUR',
  })

  it('the source account sees the amount leaving, in ITS currency', () => {
    const built = view([transfer])
    expect(built.rows).toHaveLength(1)
    expect(built.rows[0]?.effect).toBe('-500.0000')
    expect(built.rows[0]?.currency).toBe('RON')
    expect(built.rows[0]?.transferLeg).toBe('source')
    expect(built.rows[0]?.counterpartyAccountId).toBe(OTHER)
  })

  it('the destination account sees the amount arriving, in ITS OWN currency', () => {
    const built = buildLedgerView({
      list: bounded([transfer], 100),
      accountId: OTHER,
      initialBalance: '0.0000',
    })
    expect(built.rows).toHaveLength(1)
    expect(built.rows[0]?.effect).toBe('100.0000')
    // NOT 500, and NOT RON: using the other leg would be a silent conversion.
    expect(built.rows[0]?.currency).toBe('EUR')
    expect(built.rows[0]?.transferLeg).toBe('destination')
    expect(built.rows[0]?.counterpartyAccountId).toBe(ACCOUNT)
  })

  it('appears exactly once on each side, never twice on either', () => {
    expect(view([transfer]).rows.filter((r) => r.id === 'tx-transfer')).toHaveLength(1)
  })
})

describe('buildLedgerView — the running balance', () => {
  it('starts from the opening balance and follows the operations', () => {
    const built = view(
      [
        txn({ id: 'b', type: 'expense', amount: '30.0000', occurred_at: '2026-03-02' }),
        txn({ id: 'a', type: 'income', amount: '100.0000', occurred_at: '2026-03-01' }),
      ],
      '50.0000',
    )
    const byId = new Map(built.rows.map((r) => [r.id, r.runningBalance]))
    expect(byId.get('a')).toBe('150.0000') // 50 + 100
    expect(byId.get('b')).toBe('120.0000') // 150 − 30
    expect(built.computedFinalBalance).toBe('120.0000')
    expect(built.openingBalance).toBe('50.0000')
  })

  it('is replayed chronologically even though the list is newest-first', () => {
    const built = view(
      [
        txn({ id: 'newest', type: 'expense', amount: '1.0000', occurred_at: '2026-03-03' }),
        txn({ id: 'middle', type: 'expense', amount: '2.0000', occurred_at: '2026-03-02' }),
        txn({ id: 'oldest', type: 'income', amount: '10.0000', occurred_at: '2026-03-01' }),
      ],
      '0.0000',
    )
    // Display order is preserved…
    expect(built.rows.map((r) => r.id)).toEqual(['newest', 'middle', 'oldest'])
    // …while each balance is the one AFTER that operation, oldest-first.
    const byId = new Map(built.rows.map((r) => [r.id, r.runningBalance]))
    expect(byId.get('oldest')).toBe('10.0000')
    expect(byId.get('middle')).toBe('8.0000')
    expect(byId.get('newest')).toBe('7.0000')
  })

  it('breaks a same-day tie by created_at', () => {
    const built = view(
      [
        txn({ id: 'later', type: 'expense', amount: '3.0000', occurred_at: '2026-03-01', created_at: '2026-03-01T12:00:00.000Z' }),
        txn({ id: 'earlier', type: 'income', amount: '10.0000', occurred_at: '2026-03-01', created_at: '2026-03-01T08:00:00.000Z' }),
      ],
      '0.0000',
    )
    const byId = new Map(built.rows.map((r) => [r.id, r.runningBalance]))
    expect(byId.get('earlier')).toBe('10.0000')
    expect(byId.get('later')).toBe('7.0000')
  })

  it('breaks an identical occurred_at AND created_at by id — the last tiebreaker', () => {
    const same = { occurred_at: '2026-03-01', created_at: '2026-03-01T08:00:00.000Z' }
    const built = view(
      [
        txn({ id: 'tx-b', type: 'expense', amount: '3.0000', ...same }),
        txn({ id: 'tx-a', type: 'income', amount: '10.0000', ...same }),
      ],
      '0.0000',
    )
    const byId = new Map(built.rows.map((r) => [r.id, r.runningBalance]))
    // 'tx-a' sorts before 'tx-b', so it is applied first — deterministically,
    // every time, regardless of the order the rows arrived in.
    expect(byId.get('tx-a')).toBe('10.0000')
    expect(byId.get('tx-b')).toBe('7.0000')
  })

  it('is WITHHELD entirely when the history is truncated', () => {
    const rows = Array.from({ length: 4 }, (_, i) =>
      txn({ id: `tx-${i}`, amount: '10.0000', occurred_at: `2026-03-0${i + 1}` }),
    )
    const built = buildLedgerView({
      list: bounded(rows, 3), // 4 rows for a cap of 3 → truncated
      accountId: ACCOUNT,
      initialBalance: '100.0000',
    })
    expect(built.isTruncated).toBe(true)
    expect(built.hasRunningBalance).toBe(false)
    expect(built.rows.every((r) => r.runningBalance === null)).toBe(true)
    expect(built.openingBalance).toBeNull()
    expect(built.computedFinalBalance).toBeNull()
  })

  it('a set that exactly fills the cap is COMPLETE, and keeps its balances', () => {
    const rows = Array.from({ length: 3 }, (_, i) =>
      txn({ id: `tx-${i}`, amount: '10.0000', occurred_at: `2026-03-0${i + 1}` }),
    )
    const built = buildLedgerView({
      list: bounded(rows, 3),
      accountId: ACCOUNT,
      initialBalance: '100.0000',
    })
    expect(built.isTruncated).toBe(false)
    expect(built.hasRunningBalance).toBe(true)
    expect(built.computedFinalBalance).toBe('70.0000')
  })
})

describe('buildLedgerView — exact money, never a float', () => {
  it('keeps decimals a float would lose', () => {
    const built = view(
      [
        txn({ id: 'a', type: 'income', amount: '0.1000', occurred_at: '2026-03-01' }),
        txn({ id: 'b', type: 'income', amount: '0.2000', occurred_at: '2026-03-02' }),
      ],
      '0.0000',
    )
    // 0.1 + 0.2 === 0.30000000000000004 in float. Not here.
    expect(built.computedFinalBalance).toBe('0.3000')
  })

  it('survives a large balance without precision loss', () => {
    const built = view(
      [txn({ type: 'income', amount: '999999999.9900' })],
      '999999999.9900',
    )
    expect(built.computedFinalBalance).toBe('1999999999.9800')
  })

  it('handles a balance that goes negative', () => {
    const built = view([txn({ type: 'expense', amount: '150.0000' })], '100.0000')
    expect(built.computedFinalBalance).toBe('-50.0000')
  })

  it('a liability history reduces the debt with an incoming transfer', () => {
    const built = buildLedgerView({
      list: bounded(
        [
          txn({
            id: 'pay',
            type: 'transfer',
            account_id: OTHER,
            to_account_id: ACCOUNT,
            amount: '200.0000',
            to_amount: '200.0000',
            to_currency: 'RON',
            occurred_at: '2026-03-10',
          }),
          txn({ id: 'buy', type: 'expense', amount: '340.0000', occurred_at: '2026-03-03' }),
        ],
        100,
      ),
      accountId: ACCOUNT,
      initialBalance: '0.0000',
    })
    // −340 then +200 → −140 owed.
    expect(built.computedFinalBalance).toBe('-140.0000')
  })
})

describe('balanceMatchesCanonical', () => {
  it('agrees with the authority on a complete history', () => {
    const built = view([txn({ type: 'income', amount: '100.0000' })], '50.0000')
    expect(balanceMatchesCanonical(built, '150.0000')).toBe(true)
  })

  it('compares numbers, not strings — 150.00 and 150.0000 are the same balance', () => {
    const built = view([txn({ type: 'income', amount: '100.0000' })], '50.0000')
    expect(balanceMatchesCanonical(built, '150.00')).toBe(true)
  })

  it('reports a real disagreement rather than absorbing it', () => {
    const built = view([txn({ type: 'income', amount: '100.0000' })], '50.0000')
    expect(balanceMatchesCanonical(built, '151.0000')).toBe(false)
  })

  it('returns null — never false — when there is nothing to compare', () => {
    const truncated = buildLedgerView({
      list: bounded([txn({ id: 'a' }), txn({ id: 'b' })], 1),
      accountId: ACCOUNT,
      initialBalance: '0.0000',
    })
    expect(balanceMatchesCanonical(truncated, '10.0000')).toBeNull()
    const complete = view([txn({ type: 'income', amount: '1.0000' })])
    expect(balanceMatchesCanonical(complete, null)).toBeNull()
  })
})
