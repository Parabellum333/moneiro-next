import { describe, expect, it } from 'vitest'
import {
  categoryOf,
  debtCreateCore,
  emptyDraft,
  savingsCreateCore,
  toDebtTerms,
  toPlainAccountInput,
  toSavingsTerms,
  totalTermMonths,
  validateDraft,
} from './accountDraft'
import type { AccountDraft } from './accountDraft'

function draft(over: Partial<AccountDraft>): AccountDraft {
  return { ...emptyDraft('RON'), name: 'Test', ...over }
}

describe('categoryOf', () => {
  it('maps types to product families', () => {
    expect(categoryOf('cash', 'asset')).toBe('plain')
    expect(categoryOf('checking', 'asset')).toBe('plain')
    expect(categoryOf('investment', 'asset')).toBe('plain')
    expect(categoryOf('savings', 'asset')).toBe('savings')
    expect(categoryOf('card', 'asset')).toBe('debt')
    expect(categoryOf('loan', 'asset')).toBe('debt')
    expect(categoryOf('other', 'liability')).toBe('debt')
    expect(categoryOf('other', 'asset')).toBe('plain')
  })
})

describe('debt mapping', () => {
  it('keeps the owed balance positive at the boundary (DB stores the sign)', () => {
    const core = debtCreateCore(draft({ type: 'card', currentBalance: '1500' }))
    expect(core.type).toBe('card')
    expect(core.currentBalance).toBe('1500')
  })

  it('sends only card terms for a card (loan fields null)', () => {
    const terms = toDebtTerms(
      draft({ type: 'card', creditLimit: '5000', apr: '24', termYears: '5' }),
    )
    expect(terms.creditLimit).toBe('5000')
    expect(terms.productKind).toBe('card')
    expect(terms.termMonths).toBeNull()
    expect(terms.maturityDate).toBeNull()
    expect(terms.scheduledPayment).toBeNull()
  })

  it('sends only loan terms for a loan (card fields null)', () => {
    const terms = toDebtTerms(
      draft({
        type: 'loan',
        productKind: 'mortgage',
        termYears: '2',
        termMonthsPart: '6',
        creditLimit: '9000',
        apr: '7',
      }),
    )
    expect(terms.termMonths).toBe(30) // 2y 6m
    expect(terms.productKind).toBe('mortgage')
    expect(terms.creditLimit).toBeNull()
    expect(terms.minPaymentMode).toBeNull()
  })

  it('coerces an empty APR to 0 (the column is NOT NULL)', () => {
    expect(toDebtTerms(draft({ type: 'card', apr: '' })).apr).toBe('0')
  })
})

describe('totalTermMonths', () => {
  it('combines years and months', () => {
    expect(totalTermMonths(draft({ termYears: '3', termMonthsPart: '4' }))).toBe(40)
    expect(totalTermMonths(draft({ termYears: '', termMonthsPart: '' }))).toBeNull()
  })
})

describe('savings mapping', () => {
  it('carries the maturity date only for a term deposit', () => {
    const flex = toSavingsTerms(draft({ type: 'savings', savingsKind: 'flexible', maturityDate: '2027-01-01' }))
    expect(flex.maturityDate).toBeNull()
    const term = toSavingsTerms(
      draft({ type: 'savings', savingsKind: 'term_deposit', maturityDate: '2027-01-01' }),
    )
    expect(term.maturityDate).toBe('2027-01-01')
  })

  it('keeps the savings balance positive at the boundary', () => {
    expect(savingsCreateCore(draft({ type: 'savings', currentBalance: '2000' })).currentBalance).toBe(
      '2000',
    )
  })
})

describe('plain account mapping', () => {
  it('marks an "other" liability and passes overdraft only for checking', () => {
    const other = toPlainAccountInput(draft({ type: 'other', otherKind: 'liability' }))
    expect(other.is_liability).toBe(true)

    const checking = toPlainAccountInput(
      draft({ type: 'checking', overdraftLimit: '1000' }),
    )
    expect(checking.overdraft_limit).toBe('1000')

    const cash = toPlainAccountInput(draft({ type: 'cash', overdraftLimit: '500' }))
    expect(cash.overdraft_limit).toBeNull()
  })

  it('forbids spending on ineligible types', () => {
    const investment = toPlainAccountInput(
      draft({ type: 'investment', availableForSpending: true }),
    )
    expect(investment.available_for_spending).toBe(false)
  })
})

describe('validateDraft', () => {
  it('requires a type and a name', () => {
    expect(validateDraft(draft({ type: '', name: 'X' }))).toBe('finance.wizard.err.typeRequired')
    expect(validateDraft(draft({ type: 'cash', name: '  ' }))).toBe(
      'finance.validation.nameRequired',
    )
  })

  it('requires a maturity date for a term deposit', () => {
    expect(
      validateDraft(draft({ type: 'savings', savingsKind: 'term_deposit', maturityDate: '' })),
    ).toBe('finance.wizard.err.maturityRequired')
  })

  it('accepts a well-formed draft', () => {
    expect(validateDraft(draft({ type: 'cash', currentBalance: '100' }))).toBeNull()
  })
})
