import type { ScheduleResult } from '@/features/planning/domain/amortizationEngine'
import type {
  BudgetProgressView,
  InterestCalcMethod,
} from '@/features/planning/model'
import type { Exclusion, SafeToSpendResult } from '@/features/planning/safeToSpend'
import type {
  CashFlowSummary,
  ReportStatusFilter,
} from '@/features/reports/reportModel'
import type { TodayObligation } from '@/features/today/todayModel'

export const INSIGHT_QUESTIONS = [
  'safe_to_spend',
  'overdue_obligations',
  'cash_flow',
  'budget_progress',
  'debt_interest',
] as const

export type InsightQuestion = (typeof INSIGHT_QUESTIONS)[number]

export type InsightSourceId =
  | 'safe_to_spend'
  | 'today_obligations'
  | 'reports_cash_flow'
  | 'budget_progress'
  | 'debt_schedule'

export interface InsightSource {
  id: InsightSourceId
  labelCode: InsightSourceId
  route: string
  authority: 'deterministic_product_output'
}

export const INSIGHT_SOURCES: Readonly<Record<InsightSourceId, InsightSource>> = {
  safe_to_spend: {
    id: 'safe_to_spend',
    labelCode: 'safe_to_spend',
    route: '/app/plans?tab=overview',
    authority: 'deterministic_product_output',
  },
  today_obligations: {
    id: 'today_obligations',
    labelCode: 'today_obligations',
    route: '/app/today',
    authority: 'deterministic_product_output',
  },
  reports_cash_flow: {
    id: 'reports_cash_flow',
    labelCode: 'reports_cash_flow',
    route: '/app/reports',
    authority: 'deterministic_product_output',
  },
  budget_progress: {
    id: 'budget_progress',
    labelCode: 'budget_progress',
    route: '/app/plans?tab=budget',
    authority: 'deterministic_product_output',
  },
  debt_schedule: {
    id: 'debt_schedule',
    labelCode: 'debt_schedule',
    route: '/app/plans?tab=debts',
    authority: 'deterministic_product_output',
  },
}

export type InsightUnavailableReason =
  | 'source_missing'
  | 'source_loading'
  | 'source_error'
  | 'source_offline'
  | 'source_incomplete'

export type InsightSourceState<T> =
  | { status: 'ready'; data: T }
  | {
      status: 'unavailable'
      reason: Exclude<
        InsightUnavailableReason,
        'source_missing' | 'source_incomplete'
      >
    }

export type SafeToSpendInsightResult = Pick<
  SafeToSpendResult,
  | 'availableBalance'
  | 'budgetReserved'
  | 'billsUncovered'
  | 'debtPaymentsDue'
  | 'goalReserved'
  | 'plannedContributions'
  | 'safeToSpend'
  | 'deficit'
  | 'reservationsUncovered'
  | 'horizonEnd'
  | 'usedThirtyDayFallback'
  | 'nextIncomeDueDate'
  | 'exclusions'
>

export interface SafeToSpendInsightData {
  currency: string
  result: SafeToSpendInsightResult
}

export interface OverdueObligationsInsightData {
  /** Already classified by `effectiveOccurrenceStatus`; this layer never re-dates a bill. */
  items: TodayObligation[]
  totalCount: number
  truncated: boolean
}

export interface CashFlowInsightData {
  dateFrom: string
  dateTo: string
  status: ReportStatusFilter
  current: CashFlowSummary[]
  previous: CashFlowSummary[] | null
  previousDateFrom: string | null
  previousDateTo: string | null
}

export interface BudgetProgressInsightData {
  rows: BudgetProgressView[]
}

export interface DebtInterestInsightData {
  currency: string
  annualRate: string
  calculationMethod: InterestCalcMethod
  result: Pick<
    ScheduleResult,
    | 'contractualPayment'
    | 'totalPrincipal'
    | 'totalInterest'
    | 'totalFees'
    | 'totalRepaid'
    | 'payoffDate'
    | 'installmentsRemaining'
    | 'paymentBelowInterest'
  >
}

export interface InsightContext {
  safeToSpend?: InsightSourceState<SafeToSpendInsightData>
  overdueObligations?: InsightSourceState<OverdueObligationsInsightData>
  cashFlow?: InsightSourceState<CashFlowInsightData>
  budgetProgress?: InsightSourceState<BudgetProgressInsightData>
  debtInterest?: InsightSourceState<DebtInterestInsightData>
}

export type InsightFacts =
  | { kind: 'safe_to_spend'; data: SafeToSpendInsightData }
  | { kind: 'overdue_obligations'; data: OverdueObligationsInsightData }
  | { kind: 'cash_flow'; data: CashFlowInsightData }
  | { kind: 'budget_progress'; data: BudgetProgressInsightData }
  | { kind: 'debt_interest'; data: DebtInterestInsightData }

export type InsightExplanationCode =
  | 'safe_to_spend_breakdown'
  | 'overdue_obligations_summary'
  | 'cash_flow_comparison'
  | 'budget_progress_summary'
  | 'debt_interest_breakdown'
  | 'source_unavailable'

export type InsightUncertainty =
  | InsightUnavailableReason
  | 'foreign_currency_exclusions_present'
  | 'multi_currency_values_are_separate'
  | 'previous_period_unavailable'
  | 'source_rows_truncated'
  | 'unconverted_rows_present'
  | 'schedule_is_an_estimate'

export interface ReadyInsight {
  status: 'ready'
  question: InsightQuestion
  mode: 'deterministic'
  readOnly: true
  explanationCode: Exclude<InsightExplanationCode, 'source_unavailable'>
  facts: InsightFacts
  sources: InsightSource[]
  uncertainties: InsightUncertainty[]
  suggestions: readonly []
  actions: readonly []
}

export interface UnavailableInsight {
  status: 'unavailable'
  question: InsightQuestion
  mode: 'deterministic'
  readOnly: true
  explanationCode: 'source_unavailable'
  facts: null
  sources: InsightSource[]
  uncertainties: InsightUnavailableReason[]
  suggestions: readonly []
  actions: readonly []
}

export type DeterministicInsight = ReadyInsight | UnavailableInsight

export const MONEIRO_AI_LOCAL_CAPABILITIES = {
  provider: 'none',
  network: 'none',
  writes: 'none',
  financialCalculations: 'none',
  suggestions: 'none',
} as const

export type { Exclusion }
