import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AiView } from '@/features/ai/AiView'
import { explainInsight } from '@/features/ai/insightEngine'
import { INSIGHT_QUESTIONS } from '@/features/ai/insightModel'
import type {
  InsightContext,
  InsightQuestion,
  InsightSourceState,
} from '@/features/ai/insightModel'

function readyContext(): InsightContext {
  return {
    safeToSpend: {
      status: 'ready',
      data: {
        currency: 'RON',
        result: {
          availableBalance: '18400.0000',
          budgetReserved: '4200.0000',
          billsUncovered: '1350.0000',
          debtPaymentsDue: '950.0000',
          goalReserved: '1200.0000',
          plannedContributions: '500.0000',
          safeToSpend: '10200.0000',
          deficit: '0.0000',
          reservationsUncovered: '0.0000',
          horizonEnd: '2026-09-23',
          usedThirtyDayFallback: true,
          nextIncomeDueDate: null,
          exclusions: [{ reason: 'foreign_account', currency: 'EUR', count: 1 }],
        },
      },
    },
    overdueObligations: {
      status: 'ready',
      data: {
        items: [
          {
            id: 'electricity',
            merchant: 'Electricity',
            categoryId: 'utilities',
            dueDate: '2026-08-20',
            amount: '425.5000',
            currency: 'RON',
            isOverdue: true,
          },
          {
            id: 'internet',
            merchant: 'Internet',
            categoryId: 'utilities',
            dueDate: '2026-08-22',
            amount: '180.0000',
            currency: 'RON',
            isOverdue: true,
          },
        ],
        totalCount: 2,
        truncated: false,
      },
    },
    cashFlow: {
      status: 'ready',
      data: {
        dateFrom: '2026-07-26',
        dateTo: '2026-08-24',
        status: 'cleared',
        current: [
          {
            currency: 'EUR',
            incomeAmount: '2400.0000',
            expenseAmount: '980.5000',
            transactionCount: 6,
          },
          {
            currency: 'RON',
            incomeAmount: '18400.0000',
            expenseAmount: '7935.2500',
            transactionCount: 18,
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
            allocation_id: 'groceries-allocation',
            period_id: 'august-budget',
            category_id: 'groceries',
            month: '2026-08-01',
            currency: 'RON',
            planned: '2500.0000',
            spent_cleared: '1620.4000',
            spent_pending: '125.0000',
            remaining: '754.6000',
            unconverted_count: 0,
          },
          {
            allocation_id: 'housing-allocation',
            period_id: 'august-budget',
            category_id: 'housing',
            month: '2026-08-01',
            currency: 'RON',
            planned: '4200.0000',
            spent_cleared: '4200.0000',
            spent_pending: '0.0000',
            remaining: '0.0000',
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
          contractualPayment: '950.0000',
          totalPrincipal: '14600.0000',
          totalInterest: '1180.2500',
          totalFees: '120.0000',
          totalRepaid: '15900.2500',
          payoffDate: '2028-02-15',
          installmentsRemaining: 18,
          paymentBelowInterest: false,
        },
      },
    },
  }
}

const CONTEXT_KEY: Record<InsightQuestion, keyof InsightContext> = {
  safe_to_spend: 'safeToSpend',
  overdue_obligations: 'overdueObligations',
  cash_flow: 'cashFlow',
  budget_progress: 'budgetProgress',
  debt_interest: 'debtInterest',
}

function unavailable(
  reason:
    'source_loading' | 'source_error' | 'source_offline' | 'source_incomplete',
): InsightSourceState<never> {
  return { status: 'unavailable', reason }
}

/**
 * Dev/e2e-only harness. It renders the real Gate 30 view from deterministic
 * fixtures, never Auth, Supabase, an AI provider, a secret, or a network call.
 */
export function AiPageHarness() {
  const { i18n } = useTranslation('ai')
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const requested = params.get('question')
  const initialQuestion = INSIGHT_QUESTIONS.includes(requested as InsightQuestion)
    ? (requested as InsightQuestion)
    : 'safe_to_spend'
  const scenario = params.get('scenario') ?? 'ready'
  const [question, setQuestion] = useState<InsightQuestion>(initialQuestion)
  const [debtAccount, setDebtAccount] = useState('mortgage')

  useEffect(() => {
    const language = params.get('lang')
    if (
      language === 'ro' ||
      language === 'en' ||
      language === 'qps' ||
      language === 'qpr'
    ) {
      void i18n.changeLanguage(language)
    }
  }, [i18n, params])

  const context = readyContext()
  const key = CONTEXT_KEY[question]
  if (scenario === 'missing') delete context[key]
  else if (
    scenario === 'loading' ||
    scenario === 'error' ||
    scenario === 'offline' ||
    scenario === 'incomplete'
  ) {
    context[key] = unavailable(`source_${scenario}`)
  } else if (scenario === 'empty') {
    if (question === 'overdue_obligations') {
      context.overdueObligations = {
        status: 'ready',
        data: { items: [], totalCount: 0, truncated: false },
      }
    }
    if (question === 'cash_flow' && context.cashFlow?.status === 'ready') {
      context.cashFlow.data.current = []
    }
    if (question === 'budget_progress') {
      context.budgetProgress = { status: 'ready', data: { rows: [] } }
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <AiView
        question={question}
        insight={explainInsight(question, context)}
        onQuestionChange={setQuestion}
        categoryLabels={{ groceries: 'Groceries', housing: 'Housing' }}
        debtPicker={{
          value: debtAccount,
          options: [
            { value: 'mortgage', label: 'Home mortgage' },
            { value: 'credit-card', label: 'Credit card' },
          ],
          onChange: setDebtAccount,
        }}
        onRetry={() => undefined}
      />
    </main>
  )
}
