import { describe, expect, it } from 'vitest'
import { computeSafeToSpend } from '@/features/planning/safeToSpend'
import type { SafeToSpendResult } from '@/features/planning/safeToSpend'
import { deriveTodayAlerts } from './todayAlerts'
import type { TodayAlertId } from './todayAlerts'

/**
 * Premium 1.0 Gate 8a — every local alert, proven both present when its
 * condition holds and absent when it does not.
 *
 * The `SafeToSpendResult` inputs are produced by the REAL engine
 * (`computeSafeToSpend`) rather than hand-written literals, so a rule can
 * never be tested against a result shape production would not produce.
 */

const HEALTHY = computeSafeToSpend({
  baseCurrency: 'RON',
  today: '2026-08-18',
  accounts: [
    {
      id: 'acc-1',
      currency: 'RON',
      balance: '5000.0000',
      is_liability: false,
      is_archived: false,
      available_for_spending: true,
    },
  ],
  nextIncomeDueDate: '2026-09-05',
  budgetReserves: [],
  recurringBills: [],
  scheduledDebtPayments: [],
})

function idsFor(over: Partial<Parameters<typeof deriveTodayAlerts>[0]> = {}): TodayAlertId[] {
  return deriveTodayAlerts({
    hasAccounts: true,
    baseCurrency: 'RON',
    result: HEALTHY,
    overdueCount: 0,
    nextIncomeDueDate: '2026-09-05',
    ...over,
  }).map((a) => a.id)
}

describe('deriveTodayAlerts — nothing to report', () => {
  it('returns no alert for a healthy household with planned income and no overdue item', () => {
    expect(idsFor()).toEqual([])
  })

  it('returns nothing at all before there is any account (Today shows its first-run branch instead)', () => {
    expect(idsFor({ hasAccounts: false, nextIncomeDueDate: null })).toEqual([])
  })

  it('returns nothing while the engine has no result (loading or failed) — never a guess', () => {
    expect(idsFor({ result: undefined, nextIncomeDueDate: null })).toEqual([])
  })

  it('returns nothing without a base currency, since every money alert would be unlabelled', () => {
    expect(idsFor({ baseCurrency: null, nextIncomeDueDate: null })).toEqual([])
  })
})

describe('deriveTodayAlerts — deficit', () => {
  const WITH_DEFICIT = computeSafeToSpend({
    baseCurrency: 'RON',
    today: '2026-08-18',
    accounts: [
      {
        id: 'acc-1',
        currency: 'RON',
        balance: '100.0000',
        is_liability: false,
        is_archived: false,
        available_for_spending: true,
      },
    ],
    nextIncomeDueDate: '2026-09-05',
    budgetReserves: [],
    recurringBills: [
      { category_id: null, due_date: '2026-08-25', amount: '400.0000', currency: 'RON' },
    ],
    scheduledDebtPayments: [],
  })

  it('fires as danger, carrying the engine deficit and horizon, when obligations exceed the money available', () => {
    const alerts = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: WITH_DEFICIT,
      overdueCount: 0,
      nextIncomeDueDate: '2026-09-05',
    })
    const deficit = alerts.find((a) => a.id === 'deficit')
    expect(deficit?.tone).toBe('danger')
    expect(deficit?.amount).toBe(WITH_DEFICIT.deficit)
    expect(deficit?.amount).toBe('300.0000')
    expect(deficit?.currency).toBe('RON')
    expect(deficit?.date).toBe(WITH_DEFICIT.horizonEnd)
    expect(deficit?.action.to).toBe('/app/plans?tab=budget')
  })

  it('is absent when the engine reported no deficit', () => {
    expect(HEALTHY.deficit).toBe('0.0000')
    expect(idsFor()).not.toContain('deficit')
  })

  it('is ordered before every less severe alert', () => {
    const ids = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: WITH_DEFICIT,
      overdueCount: 2,
      nextIncomeDueDate: null,
    }).map((a) => a.id)
    expect(ids[0]).toBe('deficit')
    expect(ids.indexOf('overdue')).toBeLessThan(ids.indexOf('noIncomePlanned'))
  })
})

describe('deriveTodayAlerts — overdue obligations', () => {
  it('fires as a warning carrying the exact count', () => {
    const alert = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: HEALTHY,
      overdueCount: 3,
      nextIncomeDueDate: '2026-09-05',
    }).find((a) => a.id === 'overdue')
    expect(alert?.tone).toBe('warning')
    expect(alert?.count).toBe(3)
    expect(alert?.action.to).toBe('/app/plans?tab=recurring')
  })

  it('is absent at zero overdue occurrences', () => {
    expect(idsFor({ overdueCount: 0 })).not.toContain('overdue')
  })
})

describe('deriveTodayAlerts — bills due soon (Track C, CI-A1)', () => {
  it('fires as info with the count, pointing at the Plans calendar', () => {
    const alert = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: HEALTHY,
      overdueCount: 0,
      nextIncomeDueDate: '2026-09-05',
      dueSoonCount: 2,
    }).find((a) => a.id === 'dueSoon')
    expect(alert?.tone).toBe('info')
    expect(alert?.count).toBe(2)
    expect(alert?.action.to).toBe('/app/plans?tab=calendar')
  })

  it('is absent at zero or when the caller does not supply the calendar', () => {
    expect(idsFor({ dueSoonCount: 0 })).not.toContain('dueSoon')
    expect(idsFor()).not.toContain('dueSoon')
  })

  it('never sits above a warning', () => {
    expect(idsFor({ overdueCount: 1, dueSoonCount: 1 })).toEqual(['overdue', 'dueSoon'])
  })
})

describe('deriveTodayAlerts — projected shortfall (Track C, CI-A3)', () => {
  const shortfall = { currency: 'MDL', date: '2026-08-22', balance: '-1000.0000' }

  it('fires as a warning with the day, currency and projected balance', () => {
    const alert = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: HEALTHY,
      overdueCount: 0,
      nextIncomeDueDate: '2026-09-05',
      shortfall,
    }).find((a) => a.id === 'forecastNegative')
    expect(alert).toMatchObject({
      tone: 'warning',
      amount: '-1000.0000',
      currency: 'MDL',
      date: '2026-08-22',
      action: { to: '/app/plans?tab=calendar' },
    })
  })

  it('is absent without a shortfall and sits above informational alerts', () => {
    expect(idsFor({ shortfall: null })).not.toContain('forecastNegative')
    expect(idsFor({ shortfall, dueSoonCount: 1 })).toEqual(['forecastNegative', 'dueSoon'])
  })
})

describe('deriveTodayAlerts — balances and budget thresholds (Track C, CI-A7)', () => {
  it('warns about asset accounts below zero, pointing at Money', () => {
    const alert = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: HEALTHY,
      overdueCount: 0,
      nextIncomeDueDate: '2026-09-05',
      negativeAccountCount: 2,
    }).find((a) => a.id === 'negativeAccount')
    expect(alert).toMatchObject({ tone: 'warning', count: 2, action: { to: '/app/money' } })
  })

  it('warns when categories are over budget and informs when they are close', () => {
    const alerts = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: HEALTHY,
      overdueCount: 0,
      nextIncomeDueDate: '2026-09-05',
      budgetOverCount: 1,
      budgetNearCount: 3,
    })
    expect(alerts.find((a) => a.id === 'budgetOver')).toMatchObject({ tone: 'warning', count: 1 })
    expect(alerts.find((a) => a.id === 'budgetNear')).toMatchObject({ tone: 'info', count: 3 })
    expect(alerts.find((a) => a.id === 'budgetNear')?.action.to).toBe('/app/plans?tab=budget')
  })

  it('keeps every warning above every informational alert', () => {
    expect(
      idsFor({ budgetNearCount: 1, budgetOverCount: 1, negativeAccountCount: 1, overdueCount: 1, dueSoonCount: 1 }),
    ).toEqual(['overdue', 'negativeAccount', 'budgetOver', 'dueSoon', 'budgetNear'])
    expect(idsFor({ budgetNearCount: 0, budgetOverCount: 0, negativeAccountCount: 0 })).toEqual([])
  })
})

describe('deriveTodayAlerts — uncovered goal reservations', () => {
  const UNCOVERED = computeSafeToSpend({
    baseCurrency: 'RON',
    today: '2026-08-18',
    accounts: [
      {
        id: 'acc-1',
        currency: 'RON',
        balance: '1000.0000',
        is_liability: false,
        is_archived: false,
        available_for_spending: true,
      },
    ],
    nextIncomeDueDate: '2026-09-05',
    budgetReserves: [],
    recurringBills: [],
    scheduledDebtPayments: [],
    virtualReserves: [{ account_id: 'acc-1', currency: 'RON', amount: '1500.0000' }],
  })

  it('fires as a warning with the engine own uncovered amount', () => {
    const alert = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: UNCOVERED,
      overdueCount: 0,
      nextIncomeDueDate: '2026-09-05',
    }).find((a) => a.id === 'reservationsUncovered')
    expect(alert?.tone).toBe('warning')
    expect(alert?.amount).toBe(UNCOVERED.reservationsUncovered)
    expect(alert?.amount).toBe('500.0000')
    expect(alert?.action.to).toBe('/app/plans?tab=goals')
  })

  it('is absent when every reservation is covered', () => {
    expect(HEALTHY.reservationsUncovered).toBe('0.0000')
    expect(idsFor()).not.toContain('reservationsUncovered')
  })
})

describe('deriveTodayAlerts — missing essential data', () => {
  const NO_SPENDABLE: SafeToSpendResult = computeSafeToSpend({
    baseCurrency: 'RON',
    today: '2026-08-18',
    accounts: [
      {
        id: 'acc-1',
        currency: 'RON',
        balance: '900.0000',
        is_liability: false,
        is_archived: false,
        available_for_spending: false,
      },
    ],
    nextIncomeDueDate: '2026-09-05',
    budgetReserves: [],
    recurringBills: [],
    scheduledDebtPayments: [],
  })

  it('reports that no account is marked available to spend, as info, pointing at Money', () => {
    const alert = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: NO_SPENDABLE,
      overdueCount: 0,
      nextIncomeDueDate: '2026-09-05',
    }).find((a) => a.id === 'noSpendableAccount')
    expect(alert?.tone).toBe('info')
    expect(alert?.action.to).toBe('/app/money')
  })

  it('is absent as soon as a spendable base-currency account exists', () => {
    expect(idsFor()).not.toContain('noSpendableAccount')
  })

  it('reports the missing planned income (the 30-day fallback), as info, pointing at recurring', () => {
    const alert = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: HEALTHY,
      overdueCount: 0,
      nextIncomeDueDate: null,
    }).find((a) => a.id === 'noIncomePlanned')
    expect(alert?.tone).toBe('info')
    expect(alert?.action.to).toBe('/app/plans?tab=recurring')
  })

  it('is absent once an income occurrence is planned', () => {
    expect(idsFor({ nextIncomeDueDate: '2026-09-05' })).not.toContain('noIncomePlanned')
  })
})

describe('deriveTodayAlerts — purity', () => {
  it('is deterministic: the same input yields an identical result every time', () => {
    const input = {
      hasAccounts: true,
      baseCurrency: 'RON',
      result: HEALTHY,
      overdueCount: 4,
      nextIncomeDueDate: null,
    }
    expect(deriveTodayAlerts(input)).toEqual(deriveTodayAlerts(input))
  })

  it('every alert carries a real destination and a translation key, never bare copy', () => {
    const alerts = deriveTodayAlerts({
      hasAccounts: true,
      baseCurrency: 'RON',
      result: HEALTHY,
      overdueCount: 1,
      nextIncomeDueDate: null,
    })
    expect(alerts.length).toBeGreaterThan(0)
    for (const alert of alerts) {
      expect(alert.titleKey.startsWith('money:today.')).toBe(true)
      expect(alert.bodyKey.startsWith('money:today.')).toBe(true)
      expect(alert.action.labelKey.startsWith('money:today.')).toBe(true)
      expect(alert.action.to.startsWith('/app/')).toBe(true)
    }
  })
})
