import { describe, expect, it } from 'vitest'
import { computeGoalProgress } from './goalProgress'

describe('computeGoalProgress', () => {
  it('derives a dedicated goal from its account balance', () => {
    const r = computeGoalProgress({
      fundingMode: 'dedicated_account',
      targetAmount: '5000',
      linkedAccountBalance: '2000',
    })
    expect(r.current).toBe('2000.0000')
    expect(r.remaining).toBe('3000.0000')
    expect(r.percent).toBe(40)
    expect(r.reached).toBe(false)
  })

  it('derives a virtual goal from the reserved total', () => {
    const r = computeGoalProgress({
      fundingMode: 'virtual_reserve',
      targetAmount: '1000',
      reservedTotal: '250',
    })
    expect(r.current).toBe('250.0000')
    expect(r.percent).toBe(25)
  })

  it('clamps a negative balance to zero', () => {
    const r = computeGoalProgress({
      fundingMode: 'dedicated_account',
      targetAmount: '1000',
      linkedAccountBalance: '-50',
    })
    expect(r.current).toBe('0.0000')
    expect(r.percent).toBe(0)
  })

  it('reports reached and caps the percentage at 100', () => {
    const r = computeGoalProgress({
      fundingMode: 'virtual_reserve',
      targetAmount: '1000',
      reservedTotal: '1500',
    })
    expect(r.reached).toBe(true)
    expect(r.percent).toBe(100)
    expect(r.remaining).toBe('0.0000')
  })

  it('never invents a percentage when the target is zero', () => {
    const r = computeGoalProgress({
      fundingMode: 'virtual_reserve',
      targetAmount: '0',
      reservedTotal: '100',
    })
    expect(r.percent).toBeNull()
  })
})
