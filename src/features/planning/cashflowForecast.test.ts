import { describe, expect, it } from 'vitest'
import { buildCalendarItems } from './billCalendar'
import type { CalendarRule } from './billCalendar'
import { earliestShortfall, FORECAST_DAYS, forecastCashflow } from './cashflowForecast'
import type { ForecastAccount } from './cashflowForecast'

const TODAY = '2026-10-10'

const acc = (over: Partial<ForecastAccount> & { id: string }): ForecastAccount => ({
  currency: 'MDL',
  balance: '0.0000',
  is_liability: false,
  is_archived: false,
  available_for_spending: true,
  ...over,
})

const accounts: ForecastAccount[] = [
  acc({ id: 'card', balance: '3000.0000' }),
  acc({ id: 'cash', balance: '500.0000' }),
  acc({ id: 'savings', balance: '10000.0000', available_for_spending: false }),
  acc({ id: 'loan', balance: '-50000.0000', is_liability: true }),
  acc({ id: 'eur', currency: 'EUR', balance: '200.0000' }),
  acc({ id: 'old', balance: '999.0000', is_archived: true }),
]

const rules: CalendarRule[] = [
  { id: 'rent', kind: 'expense', amount: '4500.0000', currency: 'MDL', merchant: 'Chirie', category_id: null, account_id: 'card' },
  { id: 'salary', kind: 'income', amount: '20000.0000', currency: 'MDL', merchant: null, category_id: null, account_id: 'card' },
  { id: 'save', kind: 'transfer', amount: '1000.0000', currency: 'MDL', merchant: null, category_id: null, account_id: 'card', to_account_id: 'savings', to_amount: '1000.0000', to_currency: 'MDL' },
  { id: 'fromSavings', kind: 'transfer', amount: '300.0000', currency: 'MDL', merchant: null, category_id: null, account_id: 'savings', to_account_id: 'cash', to_amount: '300.0000', to_currency: 'MDL' },
  { id: 'fx', kind: 'transfer', amount: '1000.0000', currency: 'MDL', merchant: null, category_id: null, account_id: 'card', to_account_id: 'eur', to_amount: '50.0000', to_currency: 'EUR' },
  { id: 'savingsFee', kind: 'expense', amount: '10.0000', currency: 'MDL', merchant: null, category_id: null, account_id: 'savings' },
]

const occ = (id: string, rule_id: string, due_date: string) => ({
  id,
  rule_id,
  due_date,
  status: 'planned' as const,
  transaction_id: null,
})

function items(occurrences: ReturnType<typeof occ>[], debts = [] as Parameters<typeof buildCalendarItems>[0]['debts']) {
  return buildCalendarItems({ today: TODAY, rules, occurrences, debts })
}

describe('cash-flow forecast', () => {
  it('starts from spendable balances per currency only', () => {
    const [eur, mdl] = forecastCashflow({ today: TODAY, accounts, items: [] })
    expect(eur).toMatchObject({ currency: 'EUR', start: '200.0000', end: '200.0000' })
    expect(mdl).toMatchObject({ currency: 'MDL', start: '3500.0000' })
    expect(mdl!.points).toHaveLength(FORECAST_DAYS + 1)
    expect(mdl!.points[0]!.date).toBe(TODAY)
  })

  it('moves the balance on each due date and finds the first shortfall', () => {
    const [, mdl] = forecastCashflow({
      today: TODAY,
      accounts,
      items: items([occ('o1', 'rent', '2026-10-15'), occ('o2', 'salary', '2026-10-25')]),
    })
    const at = (date: string) => mdl!.points.find((p) => p.date === date)!.balance
    expect(at('2026-10-14')).toBe('3500.0000')
    expect(at('2026-10-15')).toBe('-1000.0000')
    expect(at('2026-10-25')).toBe('19000.0000')
    expect(mdl!.firstNegative).toEqual({ date: '2026-10-15', balance: '-1000.0000' })
    expect(mdl!.lowest).toEqual({ date: '2026-10-15', balance: '-1000.0000' })
  })

  it('counts overdue items today', () => {
    const [, mdl] = forecastCashflow({ today: TODAY, accounts, items: items([occ('o1', 'rent', '2026-10-01')]) })
    expect(mdl!.points[0]!.balance).toBe('-1000.0000')
  })

  it('treats transfers by which side is spendable, in each side own currency', () => {
    const [eur, mdl] = forecastCashflow({
      today: TODAY,
      accounts,
      items: items([
        occ('t1', 'save', '2026-10-11'), // spendable → savings: −1000 MDL
        occ('t2', 'fromSavings', '2026-10-12'), // savings → cash: +300 MDL
        occ('t3', 'fx', '2026-10-13'), // card → EUR account: −1000 MDL, +50 EUR
        occ('t4', 'savingsFee', '2026-10-14'), // paid from savings: no effect
      ]),
    })
    expect(mdl!.end).toBe('1800.0000')
    expect(eur!.end).toBe('250.0000')
  })

  it('subtracts debt instalments in their currency and ignores items past the horizon', () => {
    const [, mdl] = forecastCashflow({
      today: TODAY,
      accounts,
      items: items(
        [occ('late', 'rent', '2027-01-15')],
        [{ id: 'd1', account_id: 'loan', next_payment_date: '2026-10-20', scheduled_payment: '1500.0000', currency: 'MDL', is_archived: false }],
      ),
    })
    expect(mdl!.end).toBe('2000.0000')
    expect(mdl!.firstNegative).toBeNull()
  })

  it('reports the earliest shortfall across currencies', () => {
    const forecasts = forecastCashflow({
      today: TODAY,
      accounts: [acc({ id: 'a', balance: '100.0000' }), acc({ id: 'e', currency: 'EUR', balance: '10.0000' })],
      items: buildCalendarItems({
        today: TODAY,
        rules: [
          { id: 'x', kind: 'expense', amount: '200.0000', currency: 'MDL', merchant: null, category_id: null, account_id: 'a' },
          { id: 'y', kind: 'expense', amount: '20.0000', currency: 'EUR', merchant: null, category_id: null, account_id: 'e' },
        ],
        occurrences: [occ('ox', 'x', '2026-10-20'), occ('oy', 'y', '2026-10-12')],
        debts: [],
      }),
    })
    expect(earliestShortfall(forecasts)).toEqual({ currency: 'EUR', date: '2026-10-12', balance: '-10.0000' })
    expect(earliestShortfall(forecastCashflow({ today: TODAY, accounts, items: [] }))).toBeNull()
  })
})
