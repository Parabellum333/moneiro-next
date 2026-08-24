import { describe, expect, it, vi } from 'vitest'
import { explainInsight } from './insightEngine'
import { MONEIRO_AI_LOCAL_CAPABILITIES } from './insightModel'
import type { InsightContext } from './insightModel'

const safeResult = {
  availableBalance: '9007199254740993.1234',
  budgetReserved: '100.0000',
  billsUncovered: '20.0000',
  debtPaymentsDue: '30.0000',
  goalReserved: '40.0000',
  plannedContributions: '10.0000',
  safeToSpend: '9007199254740793.1234',
  deficit: '0.0000',
  reservationsUncovered: '0.0000',
  horizonEnd: '2026-09-23',
  usedThirtyDayFallback: true,
  nextIncomeDueDate: null,
  exclusions: [{ reason: 'foreign_account' as const, currency: 'EUR', count: 1 }],
}

const context: InsightContext = {
  safeToSpend: { status: 'ready', data: { currency: 'RON', result: safeResult } },
  overdueObligations: {
    status: 'ready',
    data: {
      items: [
        {
          id: 'o1',
          merchant: 'Utilities',
          categoryId: null,
          dueDate: '2026-08-20',
          amount: '75.0000',
          currency: 'RON',
          isOverdue: true,
        },
      ],
      totalCount: 1,
      truncated: false,
    },
  },
  cashFlow: {
    status: 'ready',
    data: {
      dateFrom: '2026-08-01',
      dateTo: '2026-08-31',
      status: 'cleared',
      current: [
        {
          currency: 'EUR',
          incomeAmount: '10.0000',
          expenseAmount: '2.0000',
          transactionCount: 2,
        },
        {
          currency: 'RON',
          incomeAmount: '20.0000',
          expenseAmount: '3.0000',
          transactionCount: 3,
        },
      ],
      previous: null,
      previousDateFrom: null,
      previousDateTo: null,
    },
  },
  budgetProgress: {
    status: 'ready',
    data: {
      rows: [
        {
          allocation_id: 'a1',
          period_id: 'p1',
          category_id: 'c1',
          month: '2026-08-01',
          currency: 'RON',
          planned: '500.0000',
          spent_cleared: '300.0000',
          spent_pending: '25.0000',
          remaining: '175.0000',
          unconverted_count: 1,
        },
      ],
    },
  },
  debtInterest: {
    status: 'ready',
    data: {
      currency: 'RON',
      annualRate: '12.5',
      calculationMethod: 'nominal_periodic',
      result: {
        contractualPayment: '250.0000',
        totalPrincipal: '1000.0000',
        totalInterest: '80.0000',
        totalFees: '5.0000',
        totalRepaid: '1085.0000',
        payoffDate: '2027-01-01',
        installmentsRemaining: 5,
        paymentBelowInterest: false,
      },
    },
  },
}

describe('Gate 29 deterministic insight engine', () => {
  it('copies the authoritative Safe-to-Spend breakdown exactly and works with fetch unavailable', () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('offline'))
    const result = explainInsight('safe_to_spend', context)
    expect(result).toMatchObject({
      status: 'ready',
      mode: 'deterministic',
      readOnly: true,
      explanationCode: 'safe_to_spend_breakdown',
      facts: { kind: 'safe_to_spend', data: { currency: 'RON' } },
      sources: [{ id: 'safe_to_spend', authority: 'deterministic_product_output' }],
      uncertainties: ['foreign_currency_exclusions_present'],
      suggestions: [],
      actions: [],
    })
    if (result.status !== 'ready' || result.facts.kind !== 'safe_to_spend') {
      throw new Error('unexpected result')
    }
    expect(result.facts.data.result.safeToSpend).toBe('9007199254740793.1234')
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('lists only already-classified overdue obligations and never invents an action', () => {
    const result = explainInsight('overdue_obligations', context)
    expect(result).toMatchObject({
      status: 'ready',
      explanationCode: 'overdue_obligations_summary',
      facts: { kind: 'overdue_obligations', data: { totalCount: 1 } },
      suggestions: [],
      actions: [],
    })
  })

  it('fails closed when an obligation was not classified overdue by the source', () => {
    const invalid: InsightContext = {
      overdueObligations: {
        status: 'ready',
        data: {
          items: [
            {
              ...(context.overdueObligations!.status === 'ready'
                ? context.overdueObligations!.data.items[0]!
                : never()),
              isOverdue: false,
            },
          ],
          totalCount: 1,
          truncated: false,
        },
      },
    }
    expect(explainInsight('overdue_obligations', invalid)).toMatchObject({
      status: 'unavailable',
      uncertainties: ['source_incomplete'],
      facts: null,
    })
  })

  it('keeps each cash-flow currency and exact amount separate without calculating a delta', () => {
    const result = explainInsight('cash_flow', context)
    expect(result).toMatchObject({
      status: 'ready',
      uncertainties: [
        'multi_currency_values_are_separate',
        'previous_period_unavailable',
      ],
    })
    if (result.status !== 'ready' || result.facts.kind !== 'cash_flow')
      throw new Error('unexpected result')
    expect(
      result.facts.data.current.map((row) => [row.currency, row.incomeAmount]),
    ).toEqual([
      ['EUR', '10.0000'],
      ['RON', '20.0000'],
    ])
    expect(result.facts.data).not.toHaveProperty('delta')
  })

  it('preserves budget source rows and discloses unconverted activity', () => {
    const result = explainInsight('budget_progress', context)
    expect(result).toMatchObject({
      status: 'ready',
      uncertainties: ['unconverted_rows_present'],
      facts: {
        kind: 'budget_progress',
        data: { rows: [{ remaining: '175.0000' }] },
      },
    })
  })

  it('copies the existing debt schedule output and labels it as an estimate', () => {
    const result = explainInsight('debt_interest', context)
    expect(result).toMatchObject({
      status: 'ready',
      uncertainties: ['schedule_is_an_estimate'],
      facts: {
        kind: 'debt_interest',
        data: {
          annualRate: '12.5',
          result: { totalInterest: '80.0000' },
        },
      },
    })
  })

  it.each([
    [undefined, 'source_missing'],
    [
      { status: 'unavailable', reason: 'source_loading' } as const,
      'source_loading',
    ],
    [{ status: 'unavailable', reason: 'source_error' } as const, 'source_error'],
    [
      { status: 'unavailable', reason: 'source_offline' } as const,
      'source_offline',
    ],
  ])(
    'represents unavailable source state %s without hanging or fallback facts',
    (state, reason) => {
      expect(explainInsight('safe_to_spend', { safeToSpend: state })).toMatchObject(
        {
          status: 'unavailable',
          facts: null,
          explanationCode: 'source_unavailable',
          uncertainties: [reason],
          suggestions: [],
          actions: [],
        },
      )
    },
  )

  it('is deterministic and copies arrays so later input mutation cannot rewrite the answer', () => {
    if (context.cashFlow?.status !== 'ready') throw new Error('fixture')
    const localContext: InsightContext = {
      cashFlow: {
        status: 'ready',
        data: {
          ...context.cashFlow.data,
          current: context.cashFlow.data.current.map((row) => ({ ...row })),
        },
      },
    }
    const first = explainInsight('cash_flow', localContext)
    const second = explainInsight('cash_flow', localContext)
    expect(second).toEqual(first)
    if (localContext.cashFlow?.status !== 'ready') throw new Error('fixture')
    localContext.cashFlow.data.current[0]!.incomeAmount = '999.0000'
    expect(
      first.status === 'ready' &&
        first.facts.kind === 'cash_flow' &&
        first.facts.data.current[0]!.incomeAmount,
    ).toBe('10.0000')
  })

  it('publishes an explicit zero-provider, zero-network, zero-write capability boundary', () => {
    expect(MONEIRO_AI_LOCAL_CAPABILITIES).toEqual({
      provider: 'none',
      network: 'none',
      writes: 'none',
      financialCalculations: 'none',
      suggestions: 'none',
    })
  })
})

function never(): never {
  throw new Error('unreachable fixture branch')
}
