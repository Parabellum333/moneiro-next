import { describe, expect, it } from 'vitest'
import { buildCalendarItems } from './billCalendar'
import { forecastCashflow } from './cashflowForecast'
import { applyScenario, compareScenario, comparisonGeometry } from './whatIf'
import type { ScenarioChange } from './whatIf'

const TODAY = '2026-10-10'

const items = buildCalendarItems({
  today: TODAY,
  rules: [
    { id: 'rent', kind: 'expense', amount: '4500.0000', currency: 'MDL', merchant: 'Chirie', category_id: null, account_id: 'card' },
    { id: 'netflix', kind: 'expense', amount: '189.0000', currency: 'MDL', merchant: 'Netflix', category_id: null, account_id: 'card' },
    { id: 'salary', kind: 'income', amount: '20000.0000', currency: 'MDL', merchant: null, category_id: null, account_id: 'card' },
  ],
  occurrences: [
    { id: 'o1', rule_id: 'rent', due_date: '2026-10-15', status: 'planned', transaction_id: null },
    { id: 'o2', rule_id: 'netflix', due_date: '2026-10-12', status: 'planned', transaction_id: null },
    { id: 'o3', rule_id: 'netflix', due_date: '2026-11-12', status: 'planned', transaction_id: null },
    { id: 'o4', rule_id: 'salary', due_date: '2026-10-25', status: 'planned', transaction_id: null },
  ],
  debts: [
    { id: 'd1', account_id: 'loan', next_payment_date: '2026-10-20', scheduled_payment: '1500.0000', currency: 'MDL', is_archived: false },
  ],
})

const accounts = [
  { id: 'card', currency: 'MDL', balance: '8000.0000', is_liability: false, is_archived: false, available_for_spending: true },
]

const forecast = (list = items) => forecastCashflow({ today: TODAY, accounts, items: list })

describe('what-if scenarios', () => {
  it('leaves the input untouched with no changes', () => {
    expect(applyScenario(items, [])).toEqual(items)
  })

  it('removes every occurrence of a skipped rule', () => {
    const next = applyScenario(items, [{ id: 's', type: 'skipRule', ruleId: 'netflix' }])
    expect(next.some((i) => i.sourceId === 'netflix')).toBe(false)
    expect(next).toHaveLength(items.length - 2)
  })

  it('shifts a rule by days and never shifts debt instalments', () => {
    const next = applyScenario(items, [
      { id: 'm', type: 'shiftRule', ruleId: 'salary', days: 5 },
      { id: 'n', type: 'shiftRule', ruleId: 'd1', days: 5 },
    ])
    expect(next.find((i) => i.sourceId === 'salary')!.date).toBe('2026-10-30')
    expect(next.find((i) => i.kind === 'debt')!.date).toBe('2026-10-20')
  })

  it('adds valid one-off items and ignores invalid amounts', () => {
    const changes: ScenarioChange[] = [
      { id: 'tv', type: 'oneOff', kind: 'expense', amount: '12000', currency: 'MDL', date: '2026-10-18' },
      { id: 'bad', type: 'oneOff', kind: 'expense', amount: '-5', currency: 'MDL', date: '2026-10-18' },
      { id: 'zero', type: 'oneOff', kind: 'income', amount: '0', currency: 'MDL', date: '2026-10-18' },
    ]
    const next = applyScenario(items, changes)
    const added = next.filter((i) => i.id.startsWith('whatif:'))
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ amount: '12000.0000', kind: 'expense', date: '2026-10-18' })
  })

  it('compares outcomes: a big purchase creates a shortfall, skipping the subscription improves the end', () => {
    const base = forecast()
    const withTv = forecast(
      applyScenario(items, [{ id: 'tv', type: 'oneOff', kind: 'expense', amount: '12000', currency: 'MDL', date: '2026-10-18' }]),
    )
    const [cmp] = compareScenario(base, withTv)
    expect(cmp).toMatchObject({
      currency: 'MDL',
      endDelta: '-12000.0000',
      baseFirstNegative: null,
      scenarioFirstNegative: '2026-10-18',
    })
    const noNetflix = forecast(applyScenario(items, [{ id: 's', type: 'skipRule', ruleId: 'netflix' }]))
    expect(compareScenario(base, noNetflix)[0]!.endDelta).toBe('378.0000')
  })

  it('draws both lines on one shared scale', () => {
    const base = forecast()[0]!
    const scenario = forecast(
      applyScenario(items, [{ id: 'tv', type: 'oneOff', kind: 'expense', amount: '12000', currency: 'MDL', date: '2026-10-18' }]),
    )[0]!
    const g = comparisonGeometry(base, scenario, 320, 100, 4)
    expect(g.base.split(' ')).toHaveLength(base.points.length)
    expect(g.scenario.split(' ')).toHaveLength(scenario.points.length)
    expect(g.zeroY).not.toBeNull()
    // Same first point for both: the scenario only diverges on the 18th.
    expect(g.base.split(' ')[0]).toBe(g.scenario.split(' ')[0])
  })
})
