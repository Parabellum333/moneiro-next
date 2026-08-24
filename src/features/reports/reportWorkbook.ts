import type { CellObject, Row, SheetData } from 'write-excel-file/browser'
import { cashFlowSummary } from './reportModel'
import type {
  ReportDataset,
  ReportSelection,
  SpendingByCategoryRow,
} from './reportModel'

export interface ReportWorkbookCopy {
  summarySheet: string
  cashFlowSheet: string
  categoriesSheet: string
  netWorthSheet: string
  generatedAt: string
  periodFrom: string
  periodTo: string
  status: string
  accounts: string
  categories: string
  currencies: string
  all: string
  exactMoneyNote: string
  metric: string
  currency: string
  current: string
  previous: string
  transactions: string
  income: string
  expense: string
  date: string
  category: string
  firstDate: string
  lastDate: string
  netWorth: string
  accountsCount: string
  effectsCount: string
  statusCleared: string
  statusPending: string
  statusAll: string
  uncategorized: string
}

export interface ReportWorkbookInput {
  selection: ReportSelection
  current: ReportDataset
  previous?: ReportDataset | null
  generatedAt: Date
  copy: ReportWorkbookCopy
  accountLabels: string[]
  categoryLabels: string[]
  categoryLabel: (row: SpendingByCategoryRow) => string
}

export interface ReportWorkbookSheet {
  data: SheetData
  sheet: string
  columns: Array<{ width: number }>
  stickyRowsCount?: number
  showGridLines: boolean
  orientation?: 'landscape'
}

const HEADER: CellObject = {
  fontWeight: 'bold',
  textColor: '#FFFFFF',
  backgroundColor: '#173B73',
  borderColor: '#C9D4E4',
  borderStyle: 'thin',
  wrap: true,
  alignVertical: 'center',
  height: 28,
}

const LABEL: CellObject = {
  fontWeight: 'bold',
  backgroundColor: '#EAF1FC',
  textColor: '#173B73',
}

function header(values: string[]): Row {
  return values.map((value) => ({ ...HEADER, value, type: String }))
}

function exact(value: string): CellObject {
  return { value, type: String, format: '@', align: 'right' }
}

function date(value: string): CellObject {
  return { value: new Date(`${value}T00:00:00.000Z`), type: Date, format: 'yyyy-mm-dd' }
}

function statusLabel(status: ReportSelection['status'] | 'pending' | 'cleared', copy: ReportWorkbookCopy) {
  if (status === 'pending') return copy.statusPending
  if (status === 'cleared') return copy.statusCleared
  return copy.statusAll
}

function listOrAll(values: string[], copy: ReportWorkbookCopy): string {
  return values.length ? values.join(', ') : copy.all
}

function summaryRows(input: ReportWorkbookInput): Row[] {
  const { copy, selection } = input
  const previous = new Map(
    cashFlowSummary(input.previous?.cashFlow ?? [], selection.status)
      .map((row) => [row.currency, row]),
  )
  const rows: Row[] = [
    [{ value: 'Moneiro', fontWeight: 'bold', fontSize: 18, textColor: '#173B73' }],
    [{ value: copy.exactMoneyNote, fontStyle: 'italic', wrap: true, columnSpan: 6 }],
    [],
    [
      { ...LABEL, value: copy.generatedAt },
      { value: input.generatedAt, type: Date, format: 'yyyy-mm-dd hh:mm' },
    ],
    [{ ...LABEL, value: copy.periodFrom }, date(selection.dateFrom)],
    [{ ...LABEL, value: copy.periodTo }, date(selection.dateTo)],
    [{ ...LABEL, value: copy.status }, statusLabel(selection.status, copy)],
    [{ ...LABEL, value: copy.accounts }, listOrAll(input.accountLabels, copy)],
    [{ ...LABEL, value: copy.categories }, listOrAll(input.categoryLabels, copy)],
    [{ ...LABEL, value: copy.currencies }, listOrAll(selection.currencies, copy)],
    [],
    header([
      copy.currency,
      `${copy.current} ${copy.income}`,
      `${copy.current} ${copy.expense}`,
      `${copy.previous} ${copy.income}`,
      `${copy.previous} ${copy.expense}`,
      copy.transactions,
    ]),
  ]
  for (const row of cashFlowSummary(input.current.cashFlow, selection.status)) {
    const prior = previous.get(row.currency)
    rows.push([
      row.currency,
      exact(row.incomeAmount),
      exact(row.expenseAmount),
      prior ? exact(prior.incomeAmount) : null,
      prior ? exact(prior.expenseAmount) : null,
      row.transactionCount,
    ])
  }
  return rows
}

export function buildReportWorkbook(input: ReportWorkbookInput): ReportWorkbookSheet[] {
  const { copy } = input
  const includesStatus = (status: 'pending' | 'cleared') =>
    input.selection.status === 'all' || input.selection.status === status
  const cashFlow: SheetData = [
    header([copy.date, copy.currency, copy.status, copy.income, copy.expense, copy.transactions]),
    ...input.current.cashFlow.filter((row) => includesStatus(row.status)).map((row): Row => [
      date(row.reportDate), row.currency, statusLabel(row.status, copy),
      exact(row.incomeAmount), exact(row.expenseAmount), row.transactionCount,
    ]),
  ]
  const categories: SheetData = [
    header([
      copy.category, copy.currency, copy.status, copy.expense,
      copy.transactions, copy.firstDate, copy.lastDate,
    ]),
    ...input.current.spending.filter((row) => includesStatus(row.status)).map((row): Row => [
      input.categoryLabel(row) || copy.uncategorized,
      row.currency,
      statusLabel(row.status, copy),
      exact(row.expenseAmount),
      row.transactionCount,
      date(row.firstOccurredAt),
      date(row.lastOccurredAt),
    ]),
  ]
  const netWorth: SheetData = [
    header([copy.date, copy.currency, copy.netWorth, copy.accountsCount, copy.effectsCount]),
    ...input.current.netWorth.map((row): Row => [
      date(row.reportDate), row.currency, exact(row.netWorth), row.accountCount, row.effectCount,
    ]),
  ]

  return [
    {
      data: summaryRows(input), sheet: copy.summarySheet,
      columns: [
        { width: 16 }, { width: 24 }, { width: 24 },
        { width: 24 }, { width: 24 }, { width: 16 },
      ],
      stickyRowsCount: 12, showGridLines: false,
    },
    {
      data: cashFlow, sheet: copy.cashFlowSheet,
      columns: [{ width: 14 }, { width: 12 }, { width: 16 }, { width: 24 }, { width: 24 }, { width: 16 }],
      stickyRowsCount: 1, showGridLines: false, orientation: 'landscape',
    },
    {
      data: categories, sheet: copy.categoriesSheet,
      columns: [{ width: 28 }, { width: 12 }, { width: 16 }, { width: 24 }, { width: 16 }, { width: 14 }, { width: 14 }],
      stickyRowsCount: 1, showGridLines: false, orientation: 'landscape',
    },
    {
      data: netWorth, sheet: copy.netWorthSheet,
      columns: [{ width: 14 }, { width: 12 }, { width: 24 }, { width: 16 }, { width: 16 }],
      stickyRowsCount: 1, showGridLines: false, orientation: 'landscape',
    },
  ]
}

export async function createReportWorkbookBlob(input: ReportWorkbookInput): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  return writeXlsxFile(buildReportWorkbook(input), {
    fontFamily: 'Calibri',
    fontSize: 11,
  }).toBlob()
}

export function reportWorkbookFilename(selection: ReportSelection): string {
  return `moneiro-reports_${selection.dateFrom}_${selection.dateTo}.xlsx`
}
