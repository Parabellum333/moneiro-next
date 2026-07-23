import { describe, expect, it } from 'vitest'
import { deriveContractStatus, termToInstallments } from './contractForm'
import type { TermDraft } from './contractForm'

function years(y: string, m: string): TermDraft {
  return { mode: 'years', years: y, months: m, installments: '' }
}
function count(n: string): TermDraft {
  return { mode: 'installments', years: '', months: '', installments: n }
}

describe('termToInstallments', () => {
  it('uses the instalment count directly in installments mode', () => {
    expect(termToInstallments(count('24'), 'monthly')).toBe(24)
    expect(termToInstallments(count(''), 'monthly')).toBe(0)
    expect(termToInstallments(count('0'), 'monthly')).toBe(0)
    expect(termToInstallments(count('abc'), 'monthly')).toBe(0)
  })

  it('converts years+months to instalments at the frequency', () => {
    expect(termToInstallments(years('5', ''), 'monthly')).toBe(60)
    expect(termToInstallments(years('5', ''), 'quarterly')).toBe(20)
    expect(termToInstallments(years('5', ''), 'annually')).toBe(5)
    expect(termToInstallments(years('5', ''), 'weekly')).toBe(260) // round(60*52/12)
    expect(termToInstallments(years('5', ''), 'biweekly')).toBe(130) // round(60*26/12)
    expect(termToInstallments(years('2', '6'), 'monthly')).toBe(30)
    expect(termToInstallments(years('', '18'), 'monthly')).toBe(18)
  })

  it('is zero for an empty term and defaults an unknown frequency to monthly', () => {
    expect(termToInstallments(years('', ''), 'monthly')).toBe(0)
    expect(termToInstallments(years('1', ''), 'unknown')).toBe(12)
  })
})

describe('deriveContractStatus', () => {
  const ok = { firstPaymentDate: '2026-02-15', installments: 12, originalPrincipal: '12000' }

  it('is complete only with a first payment, a term and a principal', () => {
    expect(deriveContractStatus(ok)).toBe('complete')
  })

  it('is incomplete when any required field is missing', () => {
    expect(deriveContractStatus({ ...ok, firstPaymentDate: '' })).toBe('incomplete')
    expect(deriveContractStatus({ ...ok, installments: 0 })).toBe('incomplete')
    expect(deriveContractStatus({ ...ok, originalPrincipal: '' })).toBe('incomplete')
    expect(deriveContractStatus({ ...ok, originalPrincipal: '   ' })).toBe('incomplete')
  })
})
