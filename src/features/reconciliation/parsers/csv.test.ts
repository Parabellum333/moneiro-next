import { describe, expect, it } from 'vitest'
import { detectDelimiter, mapCsvRows, parseCsvRows } from './csv'
import type { CsvMapping } from './csv'

describe('detectDelimiter', () => {
  it('detects a semicolon', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';')
  })
  it('detects a comma', () => {
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',')
  })
  it('detects a tab', () => {
    expect(detectDelimiter('a\tb\tc')).toBe('\t')
  })
})

describe('parseCsvRows', () => {
  it('parses simple rows', () => {
    expect(parseCsvRows('a,b\n1,2', ',')).toEqual([['a', 'b'], ['1', '2']])
  })
  it('strips a UTF-8 BOM', () => {
    expect(parseCsvRows('﻿a,b\n1,2', ',')).toEqual([['a', 'b'], ['1', '2']])
  })
  it('handles quoted fields with embedded delimiter', () => {
    expect(parseCsvRows('"Smith, John",10', ',')).toEqual([['Smith, John', '10']])
  })
  it('handles quoted fields with embedded newline', () => {
    expect(parseCsvRows('"line1\nline2",10', ',')).toEqual([['line1\nline2', '10']])
  })
  it('handles escaped quotes ("")', () => {
    expect(parseCsvRows('"She said ""hi""",5', ',')).toEqual([['She said "hi"', '5']])
  })
  it('handles CRLF line endings', () => {
    expect(parseCsvRows('a,b\r\n1,2\r\n', ',')).toEqual([['a', 'b'], ['1', '2']])
  })
  it('drops fully-empty rows', () => {
    expect(parseCsvRows('a,b\n\n1,2\n', ',')).toEqual([['a', 'b'], ['1', '2']])
  })
})

const signedMapping: CsvMapping = {
  hasHeader: true,
  dateFormat: 'DD/MM/YYYY',
  signMode: 'signed',
  decimalSeparator: ',',
  thousandsSeparator: '.',
  columns: { bookingDate: 0, description: 1, amount: 2, balanceAfter: 3 },
}

describe('mapCsvRows — signed amount', () => {
  it('maps a signed-amount statement with decimal comma', () => {
    const rows = parseCsvRows('Date;Description;Amount;Balance\n23/07/2026;Coffee;-12,50;1.000,00', ';')
    const out = mapCsvRows(rows, signedMapping)
    expect(out.errors).toEqual([])
    expect(out.lines).toHaveLength(1)
    expect(out.lines[0]).toMatchObject({
      bookingDate: '2026-07-23',
      description: 'Coffee',
      amount: '-12.5',
      balanceAfter: '1000',
    })
  })
  it('inverts the sign when invertSign is set', () => {
    const rows = parseCsvRows('Date;Description;Amount;Balance\n23/07/2026;Refund;-12,50;0', ';')
    const out = mapCsvRows(rows, { ...signedMapping, invertSign: true })
    expect(out.lines[0]!.amount).toBe('12.5')
  })
  it('reports an error for an unparseable amount, keeps other rows', () => {
    const rows = parseCsvRows('Date;Description;Amount;Balance\n23/07/2026;Bad;xx;0\n24/07/2026;Good;5,00;0', ';')
    const out = mapCsvRows(rows, signedMapping)
    expect(out.lines).toHaveLength(1)
    expect(out.errors).toHaveLength(1)
    expect(out.errors[0]!.row).toBe(2)
  })
})

describe('mapCsvRows — separate debit/credit', () => {
  const dcMapping: CsvMapping = {
    hasHeader: true,
    dateFormat: 'YYYY-MM-DD',
    signMode: 'debit_credit',
    decimalSeparator: '.',
    columns: { bookingDate: 0, description: 1, debit: 2, credit: 3 },
  }
  it('credit is money in (+), debit is money out (−)', () => {
    const rows = parseCsvRows('Date,Desc,Debit,Credit\n2026-07-23,Salary,,1500.00\n2026-07-24,Rent,600.00,', ',')
    const out = mapCsvRows(rows, dcMapping)
    expect(out.lines.map((l) => l.amount)).toEqual(['1500', '-600'])
  })
  it('errors when a row has neither debit nor credit', () => {
    const rows = parseCsvRows('Date,Desc,Debit,Credit\n2026-07-23,Empty,,', ',')
    const out = mapCsvRows(rows, dcMapping)
    expect(out.lines).toHaveLength(0)
    expect(out.errors[0]!.message).toMatch(/no debit or credit/)
  })
})
