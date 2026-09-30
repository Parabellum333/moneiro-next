import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { downloadBlob } from '@/features/dataExport/exportService'
import { useDisplayMode } from '@/features/displayMode/useDisplayMode'
import { categoryLabel as financeCategoryLabel } from '@/features/finance/model'
import {
  useAccounts,
  useCategories,
  useHousehold,
  useHouseholdRole,
} from '@/features/finance/useFinance'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { tk } from '@/i18n/tk'
import type { CategorySummary, ReportSelection } from './reportModel'
import {
  defaultReportSelection,
  previousReportSelection,
  reportFiltersFromSelection,
  reportRangeError,
} from './reportModel'
import {
  createReportWorkbookBlob,
  reportWorkbookFilename,
} from './reportWorkbook'
import type { ReportWorkbookCopy } from './reportWorkbook'
import { ReportsView } from './ReportsView'
import { useReportDataset } from './useReports'
import { useCategoryWatchlist } from './useCategoryWatchlist'

export function ReportsPage() {
  const { t, i18n } = useTranslation([
    'common', 'navigation', 'errors', 'accessibility', 'reports', 'money',
  ])
  const today = useProfileToday()
  const displayMode = useDisplayMode()
  const household = useHousehold()
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()
  const role = useHouseholdRole()
  const watchlist = useCategoryWatchlist()
  const [draft, setDraft] = useState<ReportSelection>(() => defaultReportSelection(today))
  const [applied, setApplied] = useState<ReportSelection>(() => defaultReportSelection(today))
  const [comparisonEnabled, setComparisonEnabled] = useState(false)
  const [exportState, setExportState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')

  const filters = useMemo(
    () => household.data ? reportFiltersFromSelection(household.data, applied) : null,
    [household.data, applied],
  )
  const priorSelection = useMemo(() => previousReportSelection(applied), [applied])
  const priorFilters = useMemo(
    () => comparisonEnabled && household.data
      ? reportFiltersFromSelection(household.data, priorSelection)
      : null,
    [comparisonEnabled, household.data, priorSelection],
  )
  const current = useReportDataset(filters)
  const previous = useReportDataset(priorFilters)

  const accounts = (accountsQuery.data ?? [])
    .filter((account) => !account.is_archived)
    .map((account) => ({ value: account.id, label: account.name }))
    .sort((a, b) => a.label.localeCompare(b.label))
  const categories = (categoriesQuery.data ?? [])
    .filter((category) => !category.is_archived)
    .map((category) => ({
      value: category.id,
      label: financeCategoryLabel(category, (key) => tk(t, key)),
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
  const currencies = [...new Set((accountsQuery.data ?? [])
    .filter((account) => !account.is_archived)
    .map((account) => account.currency))]
    .sort()
    .map((currency) => ({ value: currency, label: currency }))

  const resolveCategoryLabel = (row: CategorySummary): string => {
    const local = categoriesQuery.data?.find((category) => category.id === row.categoryId)
    if (local) return financeCategoryLabel(local, (key) => tk(t, key))
    if (row.categoryName) return row.categoryName
    if (row.categoryKey) return tk(t, `money:categories.${row.categoryKey}`)
    return t('reports:uncategorized')
  }

  const reset = () => {
    const next = defaultReportSelection(today)
    setDraft(next)
    setApplied(next)
    setComparisonEnabled(false)
    setExportState('idle')
  }

  const retry = () => {
    void Promise.all([
      household.refetch(),
      current.refetch(),
      ...(comparisonEnabled ? [previous.refetch()] : []),
    ])
  }

  const workbookCopy: ReportWorkbookCopy = {
    summarySheet: t('reports:workbook.summary'),
    cashFlowSheet: t('reports:workbook.cashFlow'),
    categoriesSheet: t('reports:workbook.categories'),
    netWorthSheet: t('reports:workbook.netWorth'),
    generatedAt: t('reports:workbook.generatedAt'),
    periodFrom: t('reports:dateFrom'),
    periodTo: t('reports:dateTo'),
    status: t('reports:status'),
    accounts: t('reports:accounts'),
    categories: t('reports:categories'),
    currencies: t('reports:currencies'),
    all: t('reports:all'),
    exactMoneyNote: t('reports:workbook.exactMoneyNote'),
    metric: t('reports:workbook.metric'),
    currency: t('reports:workbook.currency'),
    current: t('reports:workbook.current'),
    previous: t('reports:workbook.previous'),
    transactions: t('reports:workbook.transactions'),
    income: t('reports:income'),
    expense: t('reports:expense'),
    date: t('reports:workbook.date'),
    category: t('reports:workbook.category'),
    firstDate: t('reports:workbook.firstDate'),
    lastDate: t('reports:workbook.lastDate'),
    netWorth: t('reports:workbook.netWorth'),
    accountsCount: t('reports:workbook.accountsCount'),
    effectsCount: t('reports:workbook.effectsCount'),
    statusCleared: t('reports:statuses.cleared'),
    statusPending: t('reports:statuses.pending'),
    statusAll: t('reports:statuses.all'),
    uncategorized: t('reports:uncategorized'),
  }

  const exportWorkbook = async () => {
    if (role.data !== 'owner' || !current.data) return
    setExportState('loading')
    try {
      const blob = await createReportWorkbookBlob({
        selection: applied,
        current: current.data,
        previous: comparisonEnabled ? previous.data ?? null : null,
        generatedAt: new Date(),
        copy: workbookCopy,
        accountLabels: accounts
          .filter((option) => applied.accountIds.includes(option.value))
          .map((option) => option.label),
        categoryLabels: categories
          .filter((option) => applied.categoryIds.includes(option.value))
          .map((option) => option.label),
        categoryLabel: resolveCategoryLabel,
      })
      downloadBlob(blob, reportWorkbookFilename(applied))
      setExportState('success')
    } catch {
      setExportState('error')
    }
  }

  return (
    <ReportsView
      mode={displayMode.mode}
      language={i18n.language}
      draft={draft}
      applied={applied}
      current={current.data ?? null}
      previous={comparisonEnabled ? previous.data ?? null : null}
      comparisonEnabled={comparisonEnabled}
      accounts={accounts}
      categories={categories}
      currencies={currencies}
      isLoading={household.isLoading || current.isLoading || (comparisonEnabled && previous.isLoading)}
      isError={
        (household.isError && household.data === undefined) ||
        (current.isError && current.data === undefined) ||
        (comparisonEnabled && previous.isError && previous.data === undefined)
      }
      staleDataError={
        (household.isError && household.data !== undefined) ||
        (current.isError && current.data !== undefined) ||
        (comparisonEnabled && previous.isError && previous.data !== undefined)
      }
      filterDataError={accountsQuery.isError || categoriesQuery.isError}
      accessDataError={role.isError}
      canExport={role.data === 'owner'}
      exportAccessKnown={!role.isLoading && !role.isError && role.data != null}
      exportState={exportState}
      categoryLabel={resolveCategoryLabel}
      onDraftChange={(selection) => {
        setDraft(selection)
        setExportState('idle')
      }}
      onApply={() => {
        if (reportRangeError(draft.dateFrom, draft.dateTo) === null) {
          setApplied(draft)
          setExportState('idle')
        }
      }}
      onReset={reset}
      onComparisonChange={(enabled) => {
        setComparisonEnabled(enabled)
        setExportState('idle')
      }}
      onRetry={retry}
      onRetryFilterData={() => {
        void Promise.all([accountsQuery.refetch(), categoriesQuery.refetch()])
      }}
      onRetryAccessData={() => {
        void role.refetch()
      }}
      onExport={() => void exportWorkbook()}
      watchedCategories={watchlist.watched}
      onToggleWatch={watchlist.toggle}
    />
  )
}
