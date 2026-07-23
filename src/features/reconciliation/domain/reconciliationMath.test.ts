import { describe, expect, it } from 'vitest'
import { computeReconciliation } from './reconciliationMath'

describe('computeReconciliation', () => {
  it('balances when opening + movements equals the statement closing', () => {
    const r = computeReconciliation({
      openingBalance: '1000',
      confirmedMovements: ['200', '-50'], // +150
      statementClosingBalance: '1150',
    })
    expect(r.reconciledMovements).toBe('150.0000')
    expect(r.calculatedClosingBalance).toBe('1150.0000')
    expect(r.difference).toBe('0.0000')
    expect(r.balanced).toBe(true)
    expect(r.canComplete).toBe(true)
  })

  it('surfaces a non-zero difference and cannot complete', () => {
    const r = computeReconciliation({
      openingBalance: '1000',
      confirmedMovements: ['200'],
      statementClosingBalance: '1150',
    })
    expect(r.difference).toBe('-50.0000') // closing 1150 − calculated 1200
    expect(r.balanced).toBe(false)
    expect(r.canComplete).toBe(false)
  })

  it('reports pending movements separately (never in the difference)', () => {
    const r = computeReconciliation({
      openingBalance: '1000',
      confirmedMovements: ['150'],
      statementClosingBalance: '1150',
      pendingMovements: ['500', '-20'],
    })
    expect(r.balanced).toBe(true)
    expect(r.pendingTotal).toBe('480.0000')
  })

  it('cannot complete while any line is unresolved, even when balanced', () => {
    const r = computeReconciliation({
      openingBalance: '1000',
      confirmedMovements: ['150'],
      statementClosingBalance: '1150',
      unresolvedLineCount: 2,
    })
    expect(r.balanced).toBe(true)
    expect(r.canComplete).toBe(false)
    expect(r.unresolvedLineCount).toBe(2)
  })
})
