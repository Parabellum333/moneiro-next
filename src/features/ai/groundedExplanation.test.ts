import { describe, expect, it } from 'vitest'
import { INSIGHT_SOURCES } from './insightModel'
import type { DeterministicInsight, InsightUncertainty } from './insightModel'
import {
  allUncertaintyCodes,
  toGroundedExplanation,
  uncertaintyKey,
} from './groundedExplanation'

/** Gate 54 — grounded plans: links, uncertainties, no recalculation. */
const readyCashFlow: DeterministicInsight = {
  status: 'ready',
  question: 'cash_flow',
  mode: 'deterministic',
  readOnly: true,
  explanationCode: 'cash_flow_comparison',
  facts: {
    kind: 'cash_flow',
    data: {
      dateFrom: '2026-08-01',
      dateTo: '2026-08-31',
      status: 'cleared',
      current: [],
      previous: null,
      previousDateFrom: null,
      previousDateTo: null,
    },
  },
  sources: [INSIGHT_SOURCES.reports_cash_flow],
  uncertainties: ['multi_currency_values_are_separate'],
  suggestions: [],
  actions: [],
}

const missing: DeterministicInsight = {
  status: 'unavailable',
  question: 'safe_to_spend',
  mode: 'deterministic',
  readOnly: true,
  explanationCode: 'source_unavailable',
  facts: null,
  sources: [INSIGHT_SOURCES.safe_to_spend],
  uncertainties: ['source_missing'],
  suggestions: [],
  actions: [],
}

describe('grounded explanation plans', () => {
  it('maps every uncertainty code to an ai: copy key', () => {
    const codes = allUncertaintyCodes()
    expect(codes.length).toBe(11)
    for (const code of codes as InsightUncertainty[]) {
      expect(uncertaintyKey(code).startsWith('ai:')).toBe(true)
    }
  })

  it('links the authoritative source with route and label key', () => {
    const plan = toGroundedExplanation(readyCashFlow)
    expect(plan.question).toBe('cash_flow')
    expect(plan.status).toBe('ready')
    expect(plan.readOnly).toBe(true)
    expect(plan.factTitleKey).toBe('ai:facts.cashFlow.title')
    expect(plan.sources).toEqual([
      {
        route: '/app/reports',
        labelKey: 'ai:sources.reports_cash_flow',
        authority: 'deterministic_product_output',
      },
    ])
    expect(plan.uncertaintyKeys).toEqual(['ai:uncertainties.multiCurrencySeparate'])
  })

  it('passes facts through by reference and freezes the plan', () => {
    const plan = toGroundedExplanation(readyCashFlow)
    expect(plan.facts).toBe(readyCashFlow.facts)
    expect(Object.isFrozen(plan)).toBe(true)
    expect(Object.isFrozen(plan.sources)).toBe(true)
    expect(Object.isFrozen(plan.uncertaintyKeys)).toBe(true)
  })

  it('renders unavailable insights with no fact section', () => {
    const plan = toGroundedExplanation(missing)
    expect(plan.status).toBe('unavailable')
    expect(plan.factTitleKey).toBeNull()
    expect(plan.facts).toBeNull()
    expect(plan.titleKey).toBe('ai:unavailable.errorTitle')
    expect(plan.uncertaintyKeys).toEqual(['ai:unavailable.missingTitle'])
  })
})
