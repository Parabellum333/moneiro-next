import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { downloadBlob } from '@/features/dataExport/exportService'
import { tk } from '@/i18n/tk'
import type { ReportDataset, ReportSelection } from '@/features/reports/reportModel'
import {
  defaultReportSelection,
  reportRangeError,
} from '@/features/reports/reportModel'
import {
  reportFixtureCurrent,
  reportFixturePrevious,
  reportFixtureSelection,
} from '@/features/reports/reportFixtures'
import {
  createReportWorkbookBlob,
  reportWorkbookFilename,
} from '@/features/reports/reportWorkbook'
import type { ReportWorkbookCopy } from '@/features/reports/reportWorkbook'
import { ReportsView } from '@/features/reports/ReportsView'

/**
 * Dev/e2e-only harness (Etapa 5A.1d) — not shipped in real production builds
 * (routed only under import.meta.env.DEV or VITE_E2E). Renders the real page shell
 * without auth/data to prove the lazy `reports` namespace loads and renders real
 * RO/EN copy with no raw `ns:key` leak and no horizontal overflow at every breakpoint.
 */
export function ReportsPageHarness() {
  const { t, i18n } = useTranslation(['common', 'reports', 'money'])
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const mode = params.get('mode') === 'simple' ? 'simple' : 'advanced'
  const scenario = params.get('scenario') ?? 'ready'
  const owner = scenario !== 'viewer'
  const [draft, setDraft] = useState<ReportSelection>(reportFixtureSelection)
  const [applied, setApplied] = useState<ReportSelection>(reportFixtureSelection)
  const [comparison, setComparison] = useState(params.get('compare') === 'true')
  const [exportState, setExportState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')

  useEffect(() => {
    const language = params.get('lang')
    if (language === 'ro' || language === 'en' || language === 'qps' || language === 'qpr') {
      void i18n.changeLanguage(language)
    }
  }, [i18n, params])

  const current = useMemo<ReportDataset>(() => {
    if (scenario === 'empty') return { cashFlow: [], spending: [], netWorth: [] }
    const currencies = new Set(applied.currencies)
    const categories = new Set(applied.categoryIds)
    return {
      cashFlow: reportFixtureCurrent.cashFlow.filter((row) => !currencies.size || currencies.has(row.currency)),
      spending: reportFixtureCurrent.spending.filter((row) =>
        (!currencies.size || currencies.has(row.currency)) &&
        (!categories.size || (row.categoryId != null && categories.has(row.categoryId))),
      ),
      netWorth: reportFixtureCurrent.netWorth.filter((row) => !currencies.size || currencies.has(row.currency)),
    }
  }, [applied.categoryIds, applied.currencies, scenario])

  const workbookCopy: ReportWorkbookCopy = {
    summarySheet: t('reports:workbook.summary'), cashFlowSheet: t('reports:workbook.cashFlow'),
    categoriesSheet: t('reports:workbook.categories'), netWorthSheet: t('reports:workbook.netWorth'),
    generatedAt: t('reports:workbook.generatedAt'), periodFrom: t('reports:dateFrom'),
    periodTo: t('reports:dateTo'), status: t('reports:status'), accounts: t('reports:accounts'),
    categories: t('reports:categories'), currencies: t('reports:currencies'), all: t('reports:all'),
    exactMoneyNote: t('reports:workbook.exactMoneyNote'), metric: t('reports:workbook.metric'),
    currency: t('reports:workbook.currency'), current: t('reports:workbook.current'),
    previous: t('reports:workbook.previous'), transactions: t('reports:workbook.transactions'),
    income: t('reports:income'), expense: t('reports:expense'), date: t('reports:workbook.date'),
    category: t('reports:workbook.category'), firstDate: t('reports:workbook.firstDate'),
    lastDate: t('reports:workbook.lastDate'), netWorth: t('reports:workbook.netWorth'),
    accountsCount: t('reports:workbook.accountsCount'), effectsCount: t('reports:workbook.effectsCount'),
    statusCleared: t('reports:statuses.cleared'), statusPending: t('reports:statuses.pending'),
    statusAll: t('reports:statuses.all'), uncategorized: t('reports:uncategorized'),
  }

  const exportWorkbook = async () => {
    setExportState('loading')
    try {
      const blob = await createReportWorkbookBlob({
        selection: applied,
        current,
        previous: comparison ? reportFixturePrevious : null,
        generatedAt: new Date('2026-08-24T12:00:00.000Z'),
        copy: workbookCopy,
        accountLabels: [], categoryLabels: [],
        categoryLabel: (row) => row.categoryName ?? (row.categoryKey ? tk(t, `money:categories.${row.categoryKey}`) : t('reports:uncategorized')),
      })
      downloadBlob(blob, reportWorkbookFilename(applied))
      setExportState('success')
    } catch {
      setExportState('error')
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <ReportsView
        mode={mode}
        language={i18n.language}
        draft={draft}
        applied={applied}
        current={scenario === 'loading' || scenario === 'error' ? null : current}
        previous={comparison ? reportFixturePrevious : null}
        comparisonEnabled={comparison}
        accounts={[
          { value: 'checking', label: 'Daily checking' },
          { value: 'savings', label: 'Emergency savings' },
        ]}
        categories={[
          { value: 'groceries', label: t('money:categories.groceries') },
          { value: 'housing', label: t('money:categories.housing') },
          { value: 'travel', label: t('money:categories.travel') },
        ]}
        currencies={[{ value: 'EUR', label: 'EUR' }, { value: 'RON', label: 'RON' }]}
        isLoading={scenario === 'loading'}
        isError={scenario === 'error'}
        filterDataError={scenario === 'partial'}
        canExport={owner}
        exportAccessKnown
        exportState={exportState}
        categoryLabel={(row) => row.categoryName ?? (row.categoryKey ? tk(t, `money:categories.${row.categoryKey}`) : t('reports:uncategorized'))}
        onDraftChange={(selection) => {
          setDraft(selection)
          setExportState('idle')
        }}
        onApply={() => {
          if (reportRangeError(draft.dateFrom, draft.dateTo) === null) setApplied(draft)
        }}
        onReset={() => {
          const reset = defaultReportSelection('2026-08-24')
          setDraft(reset)
          setApplied(reset)
          setComparison(false)
          setExportState('idle')
        }}
        onComparisonChange={setComparison}
        onRetry={() => window.location.reload()}
        onRetryFilterData={() => window.location.reload()}
        onRetryAccessData={() => window.location.reload()}
        onExport={() => void exportWorkbook()}
      />
    </main>
  )
}
