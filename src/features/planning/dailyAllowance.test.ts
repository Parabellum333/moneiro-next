import { describe, expect, it } from 'vitest'
import { dailyAllowance } from './dailyAllowance'

describe('daily allowance', () => {
  it('spreads Safe-to-Spend over the days until the horizon, excluding the income day', () => {
    // Today 10th, income on the 25th: the money covers the 10th..24th = 15 days.
    expect(dailyAllowance('3000.0000', '2026-10-10', '2026-10-25')).toEqual({ perDay: '200.0000', days: 15 })
  })

  it('truncates at scale 4 and never rounds up', () => {
    expect(dailyAllowance('100.0000', '2026-10-10', '2026-10-13')).toEqual({ perDay: '33.3333', days: 3 })
  })

  it('crosses month and year boundaries by calendar days', () => {
    expect(dailyAllowance('620.0000', '2026-12-20', '2027-01-20').days).toBe(31)
  })

  it('uses at least one day when the horizon is today or already past', () => {
    expect(dailyAllowance('50.0000', '2026-10-10', '2026-10-10')).toEqual({ perDay: '50.0000', days: 1 })
    expect(dailyAllowance('50.0000', '2026-10-10', '2026-10-01')).toEqual({ perDay: '50.0000', days: 1 })
  })

  it('shows zero, never a negative daily figure', () => {
    expect(dailyAllowance('0.0000', '2026-10-10', '2026-10-25').perDay).toBe('0.0000')
    expect(dailyAllowance('-40.0000', '2026-10-10', '2026-10-25').perDay).toBe('0.0000')
  })
})
