import { describe, expect, it } from 'vitest'
import { netWorthHistory, sparklinePoints } from './netWorthHistory'
import type { NetWorthDailyRow } from './reportModel'

const row = (reportDate: string, currency: string, netWorth: string): NetWorthDailyRow => ({
  reportDate,
  currency,
  netWorth,
  accountCount: 2,
  effectCount: 3,
})

describe('net worth history', () => {
  it('orders each currency by date and states the change over the period', () => {
    const history = netWorthHistory([
      row('2026-10-03', 'MDL', '12000.0000'),
      row('2026-10-01', 'MDL', '10000.0000'),
      row('2026-10-02', 'MDL', '9500.5000'),
      row('2026-10-01', 'EUR', '800.0000'),
      row('2026-10-03', 'EUR', '750.0000'),
    ])
    const mdl = history.get('MDL')!
    expect(mdl.points.map((p) => p.date)).toEqual(['2026-10-01', '2026-10-02', '2026-10-03'])
    expect(mdl).toMatchObject({ startDate: '2026-10-01', start: '10000.0000', end: '12000.0000', change: '2000.0000' })
    expect(history.get('EUR')!.change).toBe('-50.0000')
  })

  it('draws a sparkline spanning min to max, and a flat line for one point', () => {
    const [mdl] = [...netWorthHistory([
      row('2026-10-01', 'MDL', '100.0000'),
      row('2026-10-02', 'MDL', '300.0000'),
      row('2026-10-03', 'MDL', '200.0000'),
    ]).values()]
    expect(sparklinePoints(mdl!, 100, 40, 2)).toBe('2,38 50,2 98,20')
    const [single] = [...netWorthHistory([row('2026-10-01', 'MDL', '5.0000')]).values()]
    expect(sparklinePoints(single!, 100, 40, 2)).toBe('2,20 98,20')
  })
})
