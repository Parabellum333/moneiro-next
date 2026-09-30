import { describe, expect, it } from 'vitest'
import {
  UNUSUAL_SPEND_MAX_ROWS,
  applyDismissed,
  flagUnusualSpend,
  type SpendRow,
} from './unusualSpend'

/** Gate 55 — deterministic signals, false-positive controls, dismiss. */
const row = (over: Partial<SpendRow> & { id: string }): SpendRow => ({
  merchant: 'Shop',
  amount: '10.0000',
  currency: 'RON',
  occurredOn: '2026-09-01',
  ...over,
})

const history = (n: number, over: Partial<SpendRow> = {}): SpendRow[] =>
  Array.from({ length: n }, (_, i) =>
    row({ id: `h${i}`, occurredOn: `2026-08-${String(1 + (i % 27)).padStart(2, '0')}`, ...over }),
  )

describe('unusual spend signals', () => {
  it('stays silent on short histories instead of guessing', () => {
    const flags = flagUnusualSpend([row({ id: 'c', amount: '999.0000' }), ...history(2)])
    expect(flags).toHaveLength(1)
    expect(flags[0]!.signals).toEqual([])
  })

  it('flags amounts at least 3x the same-merchant median', () => {
    const flags = flagUnusualSpend([row({ id: 'c', amount: '30.0000' }), ...history(4)])
    expect(flags[0]!.signals.map((s) => s.code)).toEqual(['amount_outlier'])
    expect(flags[0]!.signals[0]!.detail).toContain('30.0000 RON')
    expect(flags[0]!.dismissed).toBe(false)
  })

  it('does not flag below the multiple', () => {
    const flags = flagUnusualSpend([row({ id: 'c', amount: '29.9999' }), ...history(4)])
    expect(flags[0]!.signals).toEqual([])
  })

  it('flags a first-seen merchant only with enough same-currency history', () => {
    const seen = flagUnusualSpend([
      row({ id: 'c', merchant: 'Newplace' }),
      ...history(3, { merchant: 'Shop' }),
    ])
    expect(seen[0]!.signals.map((s) => s.code)).toEqual(['new_merchant'])

    const thin = flagUnusualSpend([row({ id: 'c', merchant: 'Newplace' }), ...history(2)])
    expect(thin[0]!.signals).toEqual([])
  })

  it('never mixes currencies', () => {
    const flags = flagUnusualSpend([
      row({ id: 'c', merchant: 'Newplace', currency: 'EUR' }),
      ...history(5, { merchant: 'Shop', currency: 'RON' }),
    ])
    // EUR history is empty (< 3) and RON rows are a different currency.
    expect(flags[0]!.signals).toEqual([])
  })

  it('compares amounts only against same-merchant rows in the same currency', () => {
    // Small EUR amounts must not make a normal RON amount look like an outlier.
    const current = row({ id: 'c', amount: '30.0000', currency: 'RON', occurredOn: '2026-09-20' })
    const eur = history(4, { amount: '5.0000', currency: 'EUR' })
    const ron = history(4, { amount: '30.0000', currency: 'RON' }).map((r) => ({ ...r, id: `r${r.id}` }))

    const mixed = flagUnusualSpend([current, ...eur, ...ron])
    expect(mixed[0]!.signals.map((s) => s.code)).not.toContain('amount_outlier')

    // Foreign-currency history alone never qualifies as a baseline.
    const foreignOnly = flagUnusualSpend([current, ...eur])
    expect(foreignOnly[0]!.signals.map((s) => s.code)).not.toContain('amount_outlier')
  })

  it('flags frequency spikes within seven days', () => {
    const flags = flagUnusualSpend([
      row({ id: 'c', occurredOn: '2026-09-01' }),
      row({ id: 'a', occurredOn: '2026-08-30' }),
      row({ id: 'b', occurredOn: '2026-08-28' }),
      row({ id: 'd', occurredOn: '2026-08-27' }),
    ])
    expect(flags[0]!.signals.map((s) => s.code)).toContain('frequency_spike')
  })

  it('ignores malformed rows and caps history', () => {
    const flags = flagUnusualSpend([
      row({ id: 'c' }),
      { id: 'bad', merchant: 'Shop', amount: 'ten', currency: 'RON', occurredOn: '2026-09-01' },
      ...history(UNUSUAL_SPEND_MAX_ROWS + 10),
    ])
    expect(flags).toHaveLength(1)
  })

  it('returns empty when there is nothing to inspect', () => {
    expect(flagUnusualSpend([])).toEqual([])
  })

  it('dismisses by id without touching signals', () => {
    const flags = flagUnusualSpend([row({ id: 'c', amount: '30.0000' }), ...history(4)])
    const dismissed = applyDismissed(flags, new Set(['c']))
    expect(dismissed[0]!.dismissed).toBe(true)
    expect(dismissed[0]!.signals).toEqual(flags[0]!.signals)
    expect(applyDismissed(flags, new Set())[0]!.dismissed).toBe(false)
  })
})
