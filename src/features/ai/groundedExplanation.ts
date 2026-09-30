import type {
  DeterministicInsight,
  InsightExplanationCode,
  InsightUncertainty,
} from './insightModel'

/**
 * Gate 54 — grounded explanation plans.
 *
 * Pure mapping from a deterministic engine insight to a render plan: source
 * links (route + `ai:` label key), uncertainty copy keys, and the fact
 * section key. Facts are passed through by reference and the plan is
 * frozen — nothing is recalculated, advised, or mutated here.
 */

const UNCERTAINTY_KEYS: Readonly<Record<InsightUncertainty, string>> = {
  source_missing: 'ai:unavailable.missingTitle',
  source_loading: 'ai:unavailable.loadingTitle',
  source_error: 'ai:unavailable.errorTitle',
  source_offline: 'ai:unavailable.offlineTitle',
  source_incomplete: 'ai:unavailable.incompleteTitle',
  foreign_currency_exclusions_present: 'ai:uncertainties.foreignCurrencyExclusions',
  multi_currency_values_are_separate: 'ai:uncertainties.multiCurrencySeparate',
  previous_period_unavailable: 'ai:uncertainties.previousPeriodUnavailable',
  source_rows_truncated: 'ai:uncertainties.sourceRowsTruncated',
  unconverted_rows_present: 'ai:uncertainties.unconvertedRows',
  schedule_is_an_estimate: 'ai:uncertainties.scheduleEstimate',
}

const FACT_TITLE_KEYS: Readonly<Record<Exclude<InsightExplanationCode, 'source_unavailable'>, string>> = {
  safe_to_spend_breakdown: 'ai:facts.safeToSpend.title',
  overdue_obligations_summary: 'ai:facts.overdue.title',
  cash_flow_comparison: 'ai:facts.cashFlow.title',
  budget_progress_summary: 'ai:facts.budget.title',
  debt_interest_breakdown: 'ai:facts.debt.title',
}

export interface GroundedSourceLink {
  route: string
  labelKey: string
  authority: 'deterministic_product_output'
}

export interface GroundedExplanation {
  readonly question: DeterministicInsight['question']
  readonly status: DeterministicInsight['status']
  readonly readOnly: true
  readonly titleKey: string
  readonly factTitleKey: string | null
  readonly facts: DeterministicInsight['facts']
  readonly sources: readonly GroundedSourceLink[]
  readonly uncertaintyKeys: readonly string[]
}

export function uncertaintyKey(code: InsightUncertainty): string {
  return UNCERTAINTY_KEYS[code]
}

export function allUncertaintyCodes(): readonly InsightUncertainty[] {
  return Object.keys(UNCERTAINTY_KEYS) as InsightUncertainty[]
}

export function toGroundedExplanation(insight: DeterministicInsight): GroundedExplanation {
  const sources: GroundedSourceLink[] = insight.sources.map((s) => ({
    route: s.route,
    labelKey: `ai:sources.${s.labelCode}`,
    authority: s.authority,
  }))
  const plan: GroundedExplanation = {
    question: insight.question,
    status: insight.status,
    readOnly: true,
    titleKey:
      insight.status === 'ready' ? 'ai:answer.deterministicTitle' : 'ai:unavailable.errorTitle',
    factTitleKey: insight.status === 'ready' ? FACT_TITLE_KEYS[insight.explanationCode] : null,
    facts: insight.facts,
    sources: Object.freeze(sources),
    uncertaintyKeys: Object.freeze(insight.uncertainties.map(uncertaintyKey)),
  }
  return Object.freeze(plan)
}
