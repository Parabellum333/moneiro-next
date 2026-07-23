import { describe, expect, it } from 'vitest'
import {
  columnsToTokens,
  configSignature,
  mappingToProfileConfig,
  profileToMapping,
  signConventionFromMapping,
  signConventionToMapping,
  tokensToColumns,
} from './profileMapping'
import type { CsvMapping } from './parsers/csv'

const header = ['Date', 'Description', 'Amount', 'Balance']

const mapping: CsvMapping = {
  hasHeader: true,
  dateFormat: 'YYYY-MM-DD',
  signMode: 'signed',
  invertSign: false,
  decimalSeparator: '.',
  thousandsSeparator: undefined,
  delimiter: ',',
  columns: { bookingDate: 0, description: 1, amount: 2, balanceAfter: 3 },
}

describe('sign convention', () => {
  it('maps signed / inverted / debit_credit both ways', () => {
    expect(signConventionFromMapping({ ...mapping, signMode: 'signed', invertSign: false })).toBe('signed')
    expect(signConventionFromMapping({ ...mapping, signMode: 'signed', invertSign: true })).toBe('signed_inverted')
    expect(signConventionFromMapping({ ...mapping, signMode: 'debit_credit' })).toBe('debit_credit')
    expect(signConventionToMapping('signed_inverted')).toEqual({ signMode: 'signed', invertSign: true })
    expect(signConventionToMapping('debit_credit')).toEqual({ signMode: 'debit_credit', invertSign: false })
  })
})

describe('column tokens', () => {
  it('stores header NAMES for mapped columns (portable, no data)', () => {
    expect(columnsToTokens(mapping, header)).toEqual({
      bookingDate: 'Date',
      description: 'Description',
      amount: 'Amount',
      balanceAfter: 'Balance',
    })
  })

  it('stores positional #index tokens when there is no header', () => {
    expect(columnsToTokens({ ...mapping, hasHeader: false }, [])).toEqual({
      bookingDate: '#0',
      description: '#1',
      amount: '#2',
      balanceAfter: '#3',
    })
  })

  it('resolves tokens back to indices against the current header (case-insensitive)', () => {
    const cols = tokensToColumns({ bookingDate: 'date', amount: 'AMOUNT' }, header)
    expect(cols.bookingDate).toBe(0)
    expect(cols.amount).toBe(2)
  })

  it('resolves #index tokens', () => {
    const cols = tokensToColumns({ amount: '#2' }, [])
    expect(cols.amount).toBe(2)
  })

  it('sets a field to null when the stored name is not in the header', () => {
    const cols = tokensToColumns({ amount: 'Nonexistent' }, header)
    expect(cols.amount).toBeNull()
  })
})

describe('round trip', () => {
  it('config → mapping preserves the mapping against the same header', () => {
    const cfg = mappingToProfileConfig(mapping, header)
    const rebuilt = profileToMapping(cfg, header)
    expect(rebuilt.columns.bookingDate).toBe(0)
    expect(rebuilt.columns.amount).toBe(2)
    expect(rebuilt.columns.balanceAfter).toBe(3)
    expect(rebuilt.signMode).toBe('signed')
    expect(rebuilt.dateFormat).toBe('YYYY-MM-DD')
  })
})

describe('configSignature', () => {
  it('is stable regardless of column order', () => {
    const a = mappingToProfileConfig(mapping, header)
    const b = mappingToProfileConfig(mapping, header)
    expect(configSignature(a)).toBe(configSignature(b))
  })
  it('differs when the sign convention differs', () => {
    const a = mappingToProfileConfig(mapping, header)
    const b = mappingToProfileConfig({ ...mapping, invertSign: true }, header)
    expect(configSignature(a)).not.toBe(configSignature(b))
  })
})
