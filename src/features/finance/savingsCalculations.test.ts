import { describe, expect, it } from 'vitest'
import {
  forecastSavings,
  goalProgress,
  requiredContribution,
} from './savingsCalculations'

describe('forecastSavings', () => {
  it('compounds monthly interest on the principal', () => {
    // 1000 @ 12% APY, monthly compounding, 12 months ≈ 1126.83.
    const r = forecastSavings({
      principal: '1000',
      apy: '12',
      compounding: 'monthly',
      months: 12,
      contribution: null,
      contributionFrequency: null,
    })
    expect(Number(r.futureBalance)).toBeGreaterThan(1126)
    expect(Number(r.futureBalance)).toBeLessThan(1128)
    expect(Number(r.interest)).toBeGreaterThan(0)
    expect(r.contributed).toBe('0.0000')
  })

  it('adds no interest for the "none" compounding option', () => {
    const r = forecastSavings({
      principal: '1000',
      apy: '12',
      compounding: 'none',
      months: 12,
      contribution: null,
      contributionFrequency: null,
    })
    expect(r.futureBalance).toBe('1000.0000')
    expect(r.interest).toBe('0.0000')
  })

  it('counts monthly contributions without interest when apy is 0', () => {
    const r = forecastSavings({
      principal: '0',
      apy: '0',
      compounding: 'none',
      months: 12,
      contribution: '100',
      contributionFrequency: 'monthly',
    })
    expect(r.contributed).toBe('1200.0000')
    expect(r.futureBalance).toBe('1200.0000')
    expect(r.interest).toBe('0.0000')
  })

  it('converts a weekly contribution to a monthly amount', () => {
    const r = forecastSavings({
      principal: '0',
      apy: '0',
      compounding: 'none',
      months: 12,
      contribution: '100',
      contributionFrequency: 'weekly',
    })
    // 100 * 52 / 12 = 433.3333 per month * 12 ≈ 5200.
    expect(Number(r.contributed)).toBeGreaterThan(5199)
    expect(Number(r.contributed)).toBeLessThan(5201)
  })

  it('flags the daily-approximation assumption', () => {
    const r = forecastSavings({
      principal: '1000',
      apy: '5',
      compounding: 'daily',
      months: 6,
      contribution: null,
      contributionFrequency: null,
    })
    expect(r.assumptions).toContain('finance.calc.assumptionDailyApprox')
  })
})

describe('goalProgress', () => {
  it('computes percent and remaining toward a goal', () => {
    const g = goalProgress('2500', '10000')!
    expect(g.percent).toBe(25)
    expect(g.remaining).toBe('7500.0000')
    expect(g.reached).toBe(false)
  })

  it('marks a reached goal', () => {
    const g = goalProgress('10000', '10000')!
    expect(g.percent).toBe(100)
    expect(g.remaining).toBe('0.0000')
    expect(g.reached).toBe(true)
  })

  it('returns null without a valid goal', () => {
    expect(goalProgress('100', null)).toBeNull()
    expect(goalProgress('100', '0')).toBeNull()
  })
})

describe('requiredContribution', () => {
  it('divides the remaining amount over the months (ceil)', () => {
    expect(requiredContribution('1000', '10000', 18)).toBe('500.0000')
  })

  it('is zero once the goal is reached or the horizon is invalid', () => {
    expect(requiredContribution('10000', '10000', 12)).toBe('0.0000')
    expect(requiredContribution('0', '1000', 0)).toBe('0.0000')
  })
})
