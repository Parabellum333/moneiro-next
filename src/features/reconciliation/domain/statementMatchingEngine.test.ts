import { describe, expect, it } from 'vitest'
import { suggestMatches } from './statementMatchingEngine'
import type { MatchCandidate, MatchLine } from './statementMatchingEngine'

function line(over: Partial<MatchLine> = {}): MatchLine {
  return { account_id: 'A', currency: 'RON', balance_delta: '-100', booking_date: '2026-07-10', description: 'Coffee Shop', ...over }
}
function cand(over: Partial<MatchCandidate>): MatchCandidate {
  return { transaction_id: 't', account_id: 'A', currency: 'RON', effect: '-100', occurred_at: '2026-07-10', description: 'Coffee Shop', ...over }
}

describe('suggestMatches — eligibility', () => {
  it('excludes a different account', () => {
    expect(suggestMatches(line(), [cand({ account_id: 'B' })]).suggestions).toHaveLength(0)
  })
  it('excludes a different currency', () => {
    expect(suggestMatches(line(), [cand({ currency: 'EUR' })]).suggestions).toHaveLength(0)
  })
  it('excludes an incompatible sign', () => {
    // line is -100 (money out); a +100 effect is the wrong direction.
    expect(suggestMatches(line({ balance_delta: '-100' }), [cand({ effect: '100' })]).suggestions).toHaveLength(0)
  })
})

describe('suggestMatches — scoring', () => {
  it('an exact amount + same date scores highest and is explained', () => {
    const r = suggestMatches(line(), [cand({ transaction_id: 't1' })])
    expect(r.suggestions[0]!.transactionId).toBe('t1')
    expect(r.suggestions[0]!.reasons).toContain('amount_exact')
    expect(r.suggestions[0]!.reasons).toContain('date_same')
    expect(r.suggestions[0]!.score).toBeGreaterThan(0.6)
    expect(r.unmatchedAmount).toBe('0.0000')
  })

  it('counts a date within the ±3 tolerance but not beyond', () => {
    const near = suggestMatches(line(), [cand({ transaction_id: 't', occurred_at: '2026-07-12' })])
    expect(near.suggestions[0]!.reasons).toContain('date_close')
    const far = suggestMatches(line(), [cand({ transaction_id: 't', occurred_at: '2026-07-20', description: 'x' })])
    // amount still exact, but no date reason.
    expect(far.suggestions[0]!.reasons).not.toContain('date_close')
    expect(far.suggestions[0]!.reasons).not.toContain('date_same')
  })

  it('rewards a matching reference id', () => {
    const r = suggestMatches(line({ reference: 'INV-42' }), [cand({ reference: 'inv-42' })])
    expect(r.suggestions[0]!.reasons).toContain('reference_match')
  })

  it('penalizes an already-reconciled transaction below a fresh one', () => {
    const r = suggestMatches(line(), [
      cand({ transaction_id: 'reconciled', already_reconciled: true }),
      cand({ transaction_id: 'fresh' }),
    ])
    expect(r.suggestions[0]!.transactionId).toBe('fresh')
  })

  it('puts an exact-amount candidate ahead of a merely similar one', () => {
    const r = suggestMatches(line(), [
      cand({ transaction_id: 'similar', effect: '-95', description: 'Coffee Shop' }),
      cand({ transaction_id: 'exact', effect: '-100', description: 'unrelated' }),
    ])
    expect(r.suggestions[0]!.transactionId).toBe('exact')
  })

  it('reports the unmatched amount when only a partial candidate exists', () => {
    const r = suggestMatches(line({ balance_delta: '-100' }), [cand({ transaction_id: 't', effect: '-40', description: 'Coffee Shop' })])
    expect(r.suggestions[0]!.allocatedAmount).toBe('40.0000')
    expect(r.unmatchedAmount).toBe('60.0000')
  })

  it('is deterministic — same input, identical output', () => {
    const l = line()
    const cs = [cand({ transaction_id: 'a' }), cand({ transaction_id: 'b', occurred_at: '2026-07-12' })]
    expect(JSON.stringify(suggestMatches(l, cs))).toBe(JSON.stringify(suggestMatches(l, cs)))
  })
})
