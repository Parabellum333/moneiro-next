import { describe, expect, it } from 'vitest'
import { buildImportLines } from './importBuild'
import type { ParsedStatement, RawStatementLine } from './parsers/types'
import { emptyMeta } from './parsers/types'

function line(over: Partial<RawStatementLine>): RawStatementLine {
  return {
    externalId: null,
    bookingDate: '2026-07-23',
    valueDate: null,
    description: 'Coffee',
    merchant: null,
    reference: null,
    amount: '-12.5',
    currency: null,
    balanceAfter: null,
    ...over,
  }
}

function statement(lines: RawStatementLine[]): ParsedStatement {
  return { format: 'csv', lines, errors: [], meta: emptyMeta() }
}

const ctx = {
  householdId: 'h1',
  importId: 'imp1',
  accountId: 'acc1',
  accountCurrency: 'RON',
  existingFingerprints: new Set<string>(),
}

describe('buildImportLines', () => {
  it('maps amount to rawAmount and balanceDelta (canonical)', () => {
    const out = buildImportLines(statement([line({ amount: '-12.50' })]), ctx)
    expect(out.newInputs).toHaveLength(1)
    expect(out.newInputs[0]).toMatchObject({ rawAmount: '-12.5', balanceDelta: '-12.5', currency: 'RON', importId: 'imp1' })
  })

  it('falls back to the account currency when the line has none', () => {
    const out = buildImportLines(statement([line({ currency: null })]), ctx)
    expect(out.newInputs[0]!.currency).toBe('RON')
    const out2 = buildImportLines(statement([line({ currency: 'EUR' })]), ctx)
    expect(out2.newInputs[0]!.currency).toBe('EUR')
  })

  it('skips duplicates already present for the account', () => {
    const first = buildImportLines(statement([line({})]), ctx)
    const fp = first.newInputs[0]!.fingerprint
    const out = buildImportLines(statement([line({})]), { ...ctx, existingFingerprints: new Set([fp]) })
    expect(out.newInputs).toHaveLength(0)
    expect(out.duplicateCount).toBe(1)
  })

  it('deduplicates within the same batch', () => {
    const out = buildImportLines(statement([line({ externalId: 'X1' }), line({ externalId: 'X1' })]), ctx)
    expect(out.newInputs).toHaveLength(1)
    expect(out.duplicateCount).toBe(1)
  })

  it('keeps distinct external ids apart', () => {
    const out = buildImportLines(statement([line({ externalId: 'A' }), line({ externalId: 'B' })]), ctx)
    expect(out.newInputs).toHaveLength(2)
  })
})
