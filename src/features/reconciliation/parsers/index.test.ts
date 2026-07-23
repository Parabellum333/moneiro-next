import { describe, expect, it } from 'vitest'
import { detectFormat, enforceLineLimit, parseByFormat } from './index'
import { MAX_LINES } from './types'
import type { ParsedStatement } from './types'

describe('detectFormat', () => {
  it('uses the extension first', () => {
    expect(detectFormat('bank.ofx', '')).toBe('ofx')
    expect(detectFormat('bank.qfx', '')).toBe('ofx')
    expect(detectFormat('bank.qif', '')).toBe('qif')
    expect(detectFormat('bank.xml', '')).toBe('camt')
    expect(detectFormat('bank.csv', '')).toBe('csv')
  })
  it('sniffs content when the extension is unknown', () => {
    expect(detectFormat('data', 'OFXHEADER:100')).toBe('ofx')
    expect(detectFormat('data', '<Document><BkToCstmrStmt/></Document>')).toBe('camt')
    expect(detectFormat('data', '!Type:Bank\nD01/01/2026')).toBe('qif')
    expect(detectFormat('data', 'a,b,c')).toBe('csv')
  })
  it('returns null when nothing matches', () => {
    expect(detectFormat('data', 'plain text no separators')).toBeNull()
  })
})

describe('enforceLineLimit', () => {
  it('truncates and records an error above MAX_LINES', () => {
    const parsed: ParsedStatement = {
      format: 'csv',
      lines: Array.from({ length: MAX_LINES + 5 }, () => ({
        externalId: null, bookingDate: '2026-01-01', valueDate: null,
        description: 'x', merchant: null, reference: null, amount: '1', currency: null, balanceAfter: null,
      })),
      errors: [],
      meta: { currency: null, openingBalance: null, closingBalance: null, periodStart: null, periodEnd: null },
    }
    const out = enforceLineLimit(parsed)
    expect(out.lines).toHaveLength(MAX_LINES)
    expect(out.errors.some((e) => /exceeds/.test(e.message))).toBe(true)
  })
})

describe('parseByFormat', () => {
  it('dispatches to the QIF parser', () => {
    const out = parseByFormat('qif', '!Type:Bank\nD2026-07-23\nT10.00\nPTest\n^', 'YYYY-MM-DD')
    expect(out.format).toBe('qif')
    expect(out.lines).toHaveLength(1)
  })
})
