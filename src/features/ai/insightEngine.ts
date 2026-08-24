import { INSIGHT_SOURCES } from './insightModel'
import type {
  BudgetProgressInsightData,
  CashFlowInsightData,
  DebtInterestInsightData,
  DeterministicInsight,
  InsightContext,
  InsightFacts,
  InsightQuestion,
  InsightSource,
  InsightSourceState,
  InsightUncertainty,
  OverdueObligationsInsightData,
  ReadyInsight,
  SafeToSpendInsightData,
} from './insightModel'

const EXACT_MONEY = /^-?\d+\.\d{4}$/
const NON_NEGATIVE_DECIMAL = /^\d+(?:\.\d+)?$/
const ISO_CURRENCY = /^[A-Z]{3}$/
const EMPTY = Object.freeze([]) as readonly []

function money(value: string): boolean {
  return EXACT_MONEY.test(value)
}

function currency(value: string): boolean {
  return ISO_CURRENCY.test(value)
}

function decimal(value: string): boolean {
  return NON_NEGATIVE_DECIMAL.test(value)
}

function count(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

function unavailable(
  question: InsightQuestion,
  source: InsightSource,
  reason:
    | 'source_missing'
    | 'source_loading'
    | 'source_error'
    | 'source_offline'
    | 'source_incomplete',
): DeterministicInsight {
  return {
    status: 'unavailable',
    question,
    mode: 'deterministic',
    readOnly: true,
    explanationCode: 'source_unavailable',
    facts: null,
    sources: [{ ...source }],
    uncertainties: [reason],
    suggestions: EMPTY,
    actions: EMPTY,
  }
}

function sourceData<T>(
  question: InsightQuestion,
  source: InsightSource,
  state: InsightSourceState<T> | undefined,
): { ok: true; data: T } | { ok: false; result: DeterministicInsight } {
  if (!state)
    return { ok: false, result: unavailable(question, source, 'source_missing') }
  if (state.status === 'unavailable') {
    return { ok: false, result: unavailable(question, source, state.reason) }
  }
  return { ok: true, data: state.data }
}

function ready(
  question: InsightQuestion,
  source: InsightSource,
  explanationCode: ReadyInsight['explanationCode'],
  facts: InsightFacts,
  uncertainties: InsightUncertainty[],
): ReadyInsight {
  return {
    status: 'ready',
    question,
    mode: 'deterministic',
    readOnly: true,
    explanationCode,
    facts,
    sources: [{ ...source }],
    uncertainties,
    suggestions: EMPTY,
    actions: EMPTY,
  }
}

function safeToSpend(context: InsightContext): DeterministicInsight {
  const question = 'safe_to_spend'
  const source = INSIGHT_SOURCES.safe_to_spend
  const resolved = sourceData(question, source, context.safeToSpend)
  if (!resolved.ok) return resolved.result
  const found = resolved.data
  const r = found.result
  const amounts = [
    r.availableBalance,
    r.budgetReserved,
    r.billsUncovered,
    r.debtPaymentsDue,
    r.goalReserved,
    r.plannedContributions,
    r.safeToSpend,
    r.deficit,
    r.reservationsUncovered,
  ]
  if (!currency(found.currency) || amounts.some((value) => !money(value))) {
    return unavailable(question, source, 'source_incomplete')
  }
  const data: SafeToSpendInsightData = {
    currency: found.currency,
    result: { ...r, exclusions: r.exclusions.map((item) => ({ ...item })) },
  }
  return ready(
    question,
    source,
    'safe_to_spend_breakdown',
    { kind: question, data },
    r.exclusions.length > 0 ? ['foreign_currency_exclusions_present'] : [],
  )
}

function overdueObligations(context: InsightContext): DeterministicInsight {
  const question = 'overdue_obligations'
  const source = INSIGHT_SOURCES.today_obligations
  const resolved = sourceData(question, source, context.overdueObligations)
  if (!resolved.ok) return resolved.result
  const found = resolved.data
  if (
    !count(found.totalCount) ||
    found.totalCount < found.items.length ||
    found.items.some(
      (item) => !item.isOverdue || !currency(item.currency) || !money(item.amount),
    )
  )
    return unavailable(question, source, 'source_incomplete')
  const data: OverdueObligationsInsightData = {
    items: found.items.map((item) => ({ ...item })),
    totalCount: found.totalCount,
    truncated: found.truncated,
  }
  return ready(
    question,
    source,
    'overdue_obligations_summary',
    { kind: question, data },
    found.truncated ? ['source_rows_truncated'] : [],
  )
}

function validCashRow(row: CashFlowInsightData['current'][number]): boolean {
  return (
    currency(row.currency) &&
    money(row.incomeAmount) &&
    money(row.expenseAmount) &&
    count(row.transactionCount)
  )
}

function cashFlow(context: InsightContext): DeterministicInsight {
  const question = 'cash_flow'
  const source = INSIGHT_SOURCES.reports_cash_flow
  const resolved = sourceData(question, source, context.cashFlow)
  if (!resolved.ok) return resolved.result
  const found = resolved.data
  if (
    found.current.some((row) => !validCashRow(row)) ||
    (found.previous?.some((row) => !validCashRow(row)) ?? false)
  )
    return unavailable(question, source, 'source_incomplete')
  const data: CashFlowInsightData = {
    ...found,
    current: found.current.map((row) => ({ ...row })),
    previous: found.previous?.map((row) => ({ ...row })) ?? null,
  }
  const currencies = new Set([
    ...data.current.map((row) => row.currency),
    ...(data.previous ?? []).map((row) => row.currency),
  ])
  const uncertainties: InsightUncertainty[] = []
  if (currencies.size > 1) uncertainties.push('multi_currency_values_are_separate')
  if (data.previous === null) uncertainties.push('previous_period_unavailable')
  return ready(
    question,
    source,
    'cash_flow_comparison',
    { kind: question, data },
    uncertainties,
  )
}

function validBudgetRow(row: BudgetProgressInsightData['rows'][number]): boolean {
  return (
    currency(row.currency) &&
    money(row.planned) &&
    money(row.spent_cleared) &&
    money(row.spent_pending) &&
    money(row.remaining) &&
    count(row.unconverted_count)
  )
}

function budgetProgress(context: InsightContext): DeterministicInsight {
  const question = 'budget_progress'
  const source = INSIGHT_SOURCES.budget_progress
  const resolved = sourceData(question, source, context.budgetProgress)
  if (!resolved.ok) return resolved.result
  const found = resolved.data
  if (found.rows.some((row) => !validBudgetRow(row))) {
    return unavailable(question, source, 'source_incomplete')
  }
  const data: BudgetProgressInsightData = {
    rows: found.rows.map((row) => ({ ...row })),
  }
  const currencies = new Set(data.rows.map((row) => row.currency))
  const uncertainties: InsightUncertainty[] = []
  if (currencies.size > 1) uncertainties.push('multi_currency_values_are_separate')
  if (data.rows.some((row) => row.unconverted_count > 0)) {
    uncertainties.push('unconverted_rows_present')
  }
  return ready(
    question,
    source,
    'budget_progress_summary',
    { kind: question, data },
    uncertainties,
  )
}

function debtInterest(context: InsightContext): DeterministicInsight {
  const question = 'debt_interest'
  const source = INSIGHT_SOURCES.debt_schedule
  const resolved = sourceData(question, source, context.debtInterest)
  if (!resolved.ok) return resolved.result
  const found = resolved.data
  const r = found.result
  if (
    !currency(found.currency) ||
    !decimal(found.annualRate) ||
    !money(r.contractualPayment) ||
    !money(r.totalPrincipal) ||
    !money(r.totalInterest) ||
    !money(r.totalFees) ||
    !money(r.totalRepaid) ||
    !count(r.installmentsRemaining)
  )
    return unavailable(question, source, 'source_incomplete')
  const data: DebtInterestInsightData = { ...found, result: { ...r } }
  return ready(
    question,
    source,
    'debt_interest_breakdown',
    { kind: question, data },
    ['schedule_is_an_estimate'],
  )
}

/**
 * Pure local explanation router. It copies already-computed product outputs;
 * it performs no money calculation, network request, provider call, or write.
 */
export function explainInsight(
  question: InsightQuestion,
  context: InsightContext,
): DeterministicInsight {
  switch (question) {
    case 'safe_to_spend':
      return safeToSpend(context)
    case 'overdue_obligations':
      return overdueObligations(context)
    case 'cash_flow':
      return cashFlow(context)
    case 'budget_progress':
      return budgetProgress(context)
    case 'debt_interest':
      return debtInterest(context)
  }
}
