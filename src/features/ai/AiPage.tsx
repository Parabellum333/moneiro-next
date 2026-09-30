import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { categoryLabel } from '@/features/finance/model'
import {
  useAccounts,
  useCategories,
  useHousehold,
} from '@/features/finance/useFinance'
import {
  useBudgetPeriods,
  useBudgetProgress,
  useDebts,
} from '@/features/planning/usePlanning'
import { useDebtRatePeriodsPage } from '@/features/planning/usePlanningHistory'
import { useSafeToSpend } from '@/features/planning/useSafeToSpend'
import { currentSchedule } from '@/features/planning/domain/contractSchedule'
import { useProfileToday } from '@/features/profile/useProfileToday'
import {
  cashFlowSummary,
  defaultReportSelection,
  reportFiltersFromSelection,
} from '@/features/reports/reportModel'
import { useReportDataset } from '@/features/reports/useReports'
import { obligationsFrom } from '@/features/today/todayModel'
import { useOnlineStatus } from '@/features/pwa/useOnlineStatus'
import { tk } from '@/i18n/tk'
import { AiView } from './AiView'
import type { AiDebtOption, AiViewProps } from './AiView'
import { explainInsight } from './insightEngine'
import type {
  BudgetProgressInsightData,
  CashFlowInsightData,
  DebtInterestInsightData,
  InsightContext,
  InsightQuestion,
  InsightSourceState,
  OverdueObligationsInsightData,
  SafeToSpendInsightData,
} from './insightModel'

type SharedViewProps = Pick<AiViewProps, 'question' | 'onQuestionChange'>

function unavailable<T>(
  reason:
    'source_loading' | 'source_error' | 'source_offline' | 'source_incomplete',
): InsightSourceState<T> {
  return { status: 'unavailable', reason }
}

function SafeToSpendSource(props: SharedViewProps) {
  const online = useOnlineStatus()
  const source = useSafeToSpend({ generateOccurrences: false })
  let state: InsightSourceState<SafeToSpendInsightData> | undefined

  if (!online) state = unavailable('source_offline')
  else if (source.isError || source.occurrenceHorizonError) {
    state = unavailable('source_error')
  } else if (source.isLoading) state = unavailable('source_loading')
  else if (!source.occurrenceHorizonReady) state = unavailable('source_incomplete')
  else if (source.hasAccounts && source.base && source.result) {
    state = {
      status: 'ready',
      data: { currency: source.base, result: source.result },
    }
  }

  const context: InsightContext = { safeToSpend: state }
  return (
    <AiView
      {...props}
      insight={explainInsight('safe_to_spend', context)}
      onRetry={source.retry}
    />
  )
}

function OverdueSource(props: SharedViewProps) {
  const online = useOnlineStatus()
  const source = useSafeToSpend({ generateOccurrences: false })
  let state: InsightSourceState<OverdueObligationsInsightData> | undefined

  if (!online) state = unavailable('source_offline')
  else if (source.isError || source.occurrenceHorizonError) {
    state = unavailable('source_error')
  } else if (source.isLoading) state = unavailable('source_loading')
  else if (!source.occurrenceHorizonReady) state = unavailable('source_incomplete')
  else {
    const overdue = obligationsFrom(
      source.upcomingBills.filter((item) => item.status === 'overdue'),
      5,
    )
    state = {
      status: 'ready',
      data: {
        items: overdue.items,
        totalCount: overdue.total,
        truncated: overdue.truncated,
      },
    }
  }

  const context: InsightContext = { overdueObligations: state }
  return (
    <AiView
      {...props}
      insight={explainInsight('overdue_obligations', context)}
      onRetry={source.retry}
    />
  )
}

function CashFlowSource(props: SharedViewProps) {
  const online = useOnlineStatus()
  const household = useHousehold()
  const today = useProfileToday()
  const selection = useMemo(() => defaultReportSelection(today), [today])
  const filters = useMemo(
    () =>
      household.data ? reportFiltersFromSelection(household.data, selection) : null,
    [household.data, selection],
  )
  const report = useReportDataset(filters)
  let state: InsightSourceState<CashFlowInsightData> | undefined

  if (!online) state = unavailable('source_offline')
  else if (household.isError || report.isError) state = unavailable('source_error')
  else if (household.isLoading || report.isLoading) {
    state = unavailable('source_loading')
  } else if (report.data) {
    state = {
      status: 'ready',
      data: {
        dateFrom: selection.dateFrom,
        dateTo: selection.dateTo,
        status: selection.status,
        current: cashFlowSummary(report.data.cashFlow, selection.status),
        previous: null,
        previousDateFrom: null,
        previousDateTo: null,
      },
    }
  }

  const context: InsightContext = { cashFlow: state }
  return (
    <AiView
      {...props}
      insight={explainInsight('cash_flow', context)}
      onRetry={() => {
        void Promise.all([household.refetch(), report.refetch()])
      }}
    />
  )
}

function BudgetSource(props: SharedViewProps) {
  const { t } = useTranslation(['common', 'ai', 'money'])
  const online = useOnlineStatus()
  const today = useProfileToday()
  const periods = useBudgetPeriods()
  const categories = useCategories()
  const currentMonth = `${today.slice(0, 7)}-01`
  const activePeriod = (periods.data ?? []).find(
    (period) => period.month === currentMonth && period.status === 'active',
  )
  const progress = useBudgetProgress(activePeriod?.id)
  let state: InsightSourceState<BudgetProgressInsightData> | undefined

  if (!online) state = unavailable('source_offline')
  else if (periods.isError || progress.isError || categories.isError) {
    state = unavailable('source_error')
  } else if (
    periods.isLoading ||
    categories.isLoading ||
    (activePeriod && progress.isLoading)
  ) {
    state = unavailable('source_loading')
  } else if (activePeriod && progress.data) {
    state = { status: 'ready', data: { rows: progress.data } }
  }

  const categoryLabels: Record<string, string> = {}
  for (const category of categories.data ?? []) {
    categoryLabels[category.id] = categoryLabel(category, (key) => tk(t, key))
  }
  const context: InsightContext = { budgetProgress: state }
  return (
    <AiView
      {...props}
      insight={explainInsight('budget_progress', context)}
      categoryLabels={categoryLabels}
      onRetry={() => {
        void Promise.all([periods.refetch(), progress.refetch(), categories.refetch()])
      }}
    />
  )
}

function DebtSource(props: SharedViewProps) {
  const online = useOnlineStatus()
  const accounts = useAccounts()
  const debts = useDebts()
  const [requestedAccountId, setRequestedAccountId] = useState('')

  const options = useMemo(() => {
    const accountById = new Map(
      (accounts.data ?? []).map((account) => [account.id, account]),
    )
    return (debts.data ?? [])
      .flatMap((debt) => {
        const account = accountById.get(debt.account_id)
        if (
          debt.is_archived ||
          !account ||
          account.is_archived ||
          !account.is_liability
        ) {
          return []
        }
        return [{ value: account.id, label: account.name }]
      })
      .sort(
        (left, right) =>
          left.label.localeCompare(right.label) ||
          left.value.localeCompare(right.value),
      )
  }, [accounts.data, debts.data])

  const selectedAccountId = options.some(
    (option) => option.value === requestedAccountId,
  )
    ? requestedAccountId
    : (options[0]?.value ?? '')
  const selectedDebt = (debts.data ?? []).find(
    (debt) => debt.account_id === selectedAccountId && !debt.is_archived,
  )
  const selectedAccount = (accounts.data ?? []).find(
    (account) => account.id === selectedAccountId && !account.is_archived,
  )
  const ratePeriods = useDebtRatePeriodsPage(selectedDebt?.id)
  let state: InsightSourceState<DebtInterestInsightData> | undefined

  if (!online) state = unavailable('source_offline')
  else if (
    accounts.isError ||
    debts.isError ||
    ratePeriods.isError ||
    ratePeriods.isNextPageError
  ) {
    state = unavailable('source_error')
  } else if (
    accounts.isLoading ||
    debts.isLoading ||
    (selectedDebt && ratePeriods.isLoading)
  ) {
    state = unavailable('source_loading')
  } else if (selectedDebt && selectedAccount) {
    if (!ratePeriods.endReached) {
      state = unavailable('source_incomplete')
    } else {
      try {
        const schedule = currentSchedule(
          selectedDebt,
          selectedAccount,
          ratePeriods.rows,
        )
        if (!schedule.ok) state = unavailable('source_incomplete')
        else {
          state = {
            status: 'ready',
            data: {
              currency: selectedAccount.currency,
              annualRate: schedule.result.rows[0]?.annualRate ?? selectedDebt.apr,
              calculationMethod:
                selectedDebt.interest_calculation_method ?? 'nominal_periodic',
              result: schedule.result,
            },
          }
        }
      } catch {
        state = unavailable('source_incomplete')
      }
    }
  }

  const debtPicker =
    options.length > 0
      ? {
          value: selectedAccountId,
          options: options satisfies AiDebtOption[],
          onChange: setRequestedAccountId,
        }
      : undefined
  const context: InsightContext = { debtInterest: state }
  return (
    <AiView
      {...props}
      insight={explainInsight('debt_interest', context)}
      debtPicker={debtPicker}
      onRetry={() => {
        void Promise.all([accounts.refetch(), debts.refetch()])
        ratePeriods.retry()
      }}
    />
  )
}

function SelectedInsight(props: SharedViewProps) {
  switch (props.question) {
    case 'safe_to_spend':
      return <SafeToSpendSource {...props} />
    case 'overdue_obligations':
      return <OverdueSource {...props} />
    case 'cash_flow':
      return <CashFlowSource {...props} />
    case 'budget_progress':
      return <BudgetSource {...props} />
    case 'debt_interest':
      return <DebtSource {...props} />
  }
}

export function AiPage() {
  const [question, setQuestion] = useState<InsightQuestion>('safe_to_spend')
  return <SelectedInsight question={question} onQuestionChange={setQuestion} />
}
