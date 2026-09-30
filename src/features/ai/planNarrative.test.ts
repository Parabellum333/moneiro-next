import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  narrateBudget,
  narrateDebt,
  narrateGoal,
} from './planNarrative'

/** Gate 56 — passthrough narratives, no new math, no advice. */
describe('plan narratives', () => {
  it('narrates a goal with verbatim figures and no derived ratios', () => {
    const n = narrateGoal({
      title: 'Emergency',
      targetAmount: '3000.0000',
      reservedAmount: '1200.0000',
      remainingAmount: '1800.0000',
      currency: 'RON',
      targetDate: '2027-01-01',
    })
    expect(n.titleKey).toBe('ai:facts.goal.title')
    expect(n.rows.map((r) => r.value)).toEqual([
      '3000.0000 RON',
      '1200.0000 RON',
      '1800.0000 RON',
      '2027-01-01',
    ])
    expect(n.uncertaintyKeys).toEqual([])
    expect(n.sourceRoute).toBe('/app/plans?tab=goals')
    expect(Object.isFrozen(n)).toBe(true)
  })

  it('omits the date row when no target date is stored', () => {
    const n = narrateGoal({
      title: 'G',
      targetAmount: '1.0000',
      reservedAmount: '0.0000',
      remainingAmount: '1.0000',
      currency: 'MDL',
      targetDate: null,
    })
    expect(n.rows).toHaveLength(3)
  })

  it('labels the debt schedule as an estimate with its source', () => {
    const n = narrateDebt({
      annualRate: '9.5000',
      methodLabelKey: 'ai:facts.debt.methods.nominal_periodic',
      contractualPayment: '250.0000',
      principalRemaining: '10000.0000',
      estimatedInterest: '1500.0000',
      currency: 'RON',
      payoffDate: null,
    })
    expect(n.uncertaintyKeys).toEqual(['ai:uncertainties.scheduleEstimate'])
    expect(n.rows[0]!.value).toBe('9.5000% ai:facts.debt.methods.nominal_periodic')
    expect(n.sourceLabelKey).toBe('ai:sources.debtSchedule')
  })

  it('discloses unconverted budget rows and nothing else', () => {
    const clean = narrateBudget({
      planned: '100.0000',
      spentCleared: '40.0000',
      spentPending: '5.0000',
      remaining: '55.0000',
      currency: 'RON',
      unconvertedCount: 0,
    })
    expect(clean.uncertaintyKeys).toEqual([])
    const flagged = narrateBudget({
      planned: '100.0000',
      spentCleared: '40.0000',
      spentPending: '5.0000',
      remaining: '55.0000',
      currency: 'RON',
      unconvertedCount: 2,
    })
    expect(flagged.uncertaintyKeys).toEqual(['ai:uncertainties.unconvertedRows'])
    expect(flagged.rows.map((r) => r.value)).toEqual([
      '100.0000 RON',
      '40.0000 RON',
      '5.0000 RON',
      '55.0000 RON',
    ])
  })

  it('contains no advice, recommendation, or arithmetic primitive', () => {
    const raw = readFileSync(join(process.cwd(), 'src/features/ai/planNarrative.ts'), 'utf8')
    // Comments document the rule and routes live in strings: strip both like
    // the feature boundary scans. What must not exist is executable wording
    // or arithmetic on figures.
    const source = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''")
    const lowered = source.toLowerCase()
    for (const banned of ['should', 'recommend', 'advice', 'you owe', 'must pay']) {
      expect(lowered, `contains "${banned}"`).not.toContain(banned)
    }
    // No arithmetic on figures: values are only interpolated into strings.
    expect(source).not.toMatch(/[a-zA-Z)]\s*[+\-*/]\s*[a-zA-Z(]/)
  })
})
