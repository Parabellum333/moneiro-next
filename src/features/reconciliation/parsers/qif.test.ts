import { describe, expect, it } from 'vitest'
import { parseQif } from './qif'

const QIF = `!Type:Bank
D23/07/2026
T-12,50
PCoffee Shop
MCard purchase
N1001
C*
^
D24/07/2026
T1500,00
PSalary
^`

describe('parseQif', () => {
  it('parses records ending with ^ using the given date format', () => {
    const out = parseQif(QIF, 'DD/MM/YYYY')
    expect(out.errors).toEqual([])
    expect(out.lines).toHaveLength(2)
    expect(out.lines[0]).toMatchObject({
      bookingDate: '2026-07-23',
      amount: '-12.5',
      merchant: 'Coffee Shop',
      reference: '1001',
      externalId: '1001',
    })
    expect(out.lines[1]).toMatchObject({ bookingDate: '2026-07-24', amount: '1500', merchant: 'Salary' })
  })
  it('respects an explicit US date format (no guessing)', () => {
    const out = parseQif('!Type:Bank\nD07/08/2026\nT1,00\n^', 'MM/DD/YYYY')
    expect(out.lines[0]!.bookingDate).toBe('2026-07-08')
  })
  it('reports an error for a record missing amount or date', () => {
    const out = parseQif('!Type:Bank\nPNo amount\n^', 'DD/MM/YYYY')
    expect(out.lines).toHaveLength(0)
    expect(out.errors).toHaveLength(1)
  })
})
