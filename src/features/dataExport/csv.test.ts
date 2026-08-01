import { describe, expect, it } from 'vitest'
import { csvCell, rowsToCsv } from './csv'

describe('csvCell — formula injection defense', () => {
  it.each(['=SUM(A1:A9)', '+1+1', '-1+1', '@Merchant'])(
    'prefixes a leading formula-trigger character %s with a single quote',
    (value) => {
      expect(csvCell(value)).toBe(`'${value}`)
    },
  )

  it('a value with BOTH a leading trigger and a comma is neutralized AND quoted', () => {
    expect(csvCell('@SUM(1,1)')).toBe(`"'@SUM(1,1)"`)
  })

  it('does not touch a value with no leading trigger character', () => {
    expect(csvCell('Coffee shop')).toBe('Coffee shop')
    expect(csvCell('12.50')).toBe('12.50')
  })

  it('a merchant name containing "=" NOT at the start is left alone', () => {
    expect(csvCell('A=B Store')).toBe('A=B Store')
  })

  it('quotes a value containing a comma, quote, or newline', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('a"b')).toBe('"a""b"')
    expect(csvCell('a\nb')).toBe('"a\nb"')
  })

  it('neutralizes formula injection AND quotes when both apply', () => {
    expect(csvCell('=A1,B1')).toBe('"\'=A1,B1"')
  })

  it('renders null/undefined as an empty cell', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
  })

  it('stringifies a non-string value (e.g. a boolean or number)', () => {
    expect(csvCell(true)).toBe('true')
    expect(csvCell(42)).toBe('42')
  })
})

describe('rowsToCsv', () => {
  it('produces a header row plus one row per record, in the given column order', () => {
    const csv = rowsToCsv(['id', 'name'], [{ id: '1', name: 'Cash' }, { id: '2', name: 'Card' }])
    expect(csv).toBe('id,name\r\n1,Cash\r\n2,Card\r\n')
  })

  it('never uses object key order — always the explicit column list', () => {
    const csv = rowsToCsv(['a', 'b'], [{ b: '2', a: '1' }])
    expect(csv).toBe('a,b\r\n1,2\r\n')
  })

  it('fills a missing field as an empty cell rather than shifting columns', () => {
    const csv = rowsToCsv(['a', 'b', 'c'], [{ a: '1', c: '3' }])
    expect(csv).toBe('a,b,c\r\n1,,3\r\n')
  })

  it('a multiline field value is quoted and round-trips its internal newline verbatim, never shifting the row grid', () => {
    const csv = rowsToCsv(
      ['id', 'note', 'amount'],
      [{ id: '1', note: 'Line one\nLine two', amount: '10.00' }, { id: '2', note: 'no newline', amount: '5.00' }],
    )
    expect(csv).toBe('id,note,amount\r\n1,"Line one\nLine two",10.00\r\n2,no newline,5.00\r\n')
  })

  it('null and undefined values across mixed rows never desynchronize the column grid', () => {
    const csv = rowsToCsv(
      ['id', 'note'],
      [{ id: '1', note: null }, { id: '2', note: undefined }, { id: '3', note: 'present' }],
    )
    expect(csv).toBe('id,note\r\n1,\r\n2,\r\n3,present\r\n')
  })

  it('produces just the header row for zero records', () => {
    expect(rowsToCsv(['a', 'b'], [])).toBe('a,b\r\n')
  })
})
