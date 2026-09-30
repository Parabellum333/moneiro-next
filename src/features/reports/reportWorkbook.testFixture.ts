import type { ReportWorkbookCopy, ReportWorkbookInput } from './reportWorkbook'

export const workbookCopy: ReportWorkbookCopy = {
  summarySheet: 'Summary', cashFlowSheet: 'Cash Flow', categoriesSheet: 'Categories',
  netWorthSheet: 'Net Worth', generatedAt: 'Generated at', periodFrom: 'From', periodTo: 'To',
  status: 'Status', accounts: 'Accounts', categories: 'Categories', currencies: 'Currencies',
  all: 'All', exactMoneyNote: 'Money values are exact decimal text.', metric: 'Metric',
  currency: 'Currency', current: 'Current', previous: 'Previous', transactions: 'Transactions',
  income: 'Income', expense: 'Expense', date: 'Date', category: 'Category',
  firstDate: 'First date', lastDate: 'Last date', netWorth: 'Net worth',
  accountsCount: 'Accounts count', effectsCount: 'Effects count',
  statusCleared: 'Cleared', statusPending: 'Pending', statusAll: 'All statuses',
  uncategorized: 'Uncategorized',
}

export const workbookInput: ReportWorkbookInput = {
  selection: {
    dateFrom: '2026-08-01', dateTo: '2026-08-31', accountIds: [], categoryIds: [],
    currencies: ['RON', 'EUR'], status: 'cleared',
  },
  current: {
    cashFlow: [{
      reportDate: '2026-08-02', currency: 'RON', status: 'cleared',
      incomeAmount: '9007199254740993.1234', expenseAmount: '12.3400', transactionCount: 2,
    }],
    spending: [{
      categoryId: 'c1', categoryKey: 'groceries', categoryName: null, currency: 'RON',
      status: 'cleared', expenseAmount: '12.3400', transactionCount: 1,
      firstOccurredAt: '2026-08-02', lastOccurredAt: '2026-08-02',
    }],
    netWorth: [{
      reportDate: '2026-08-31', currency: 'RON', netWorth: '-0.0001',
      accountCount: 2, effectCount: 7,
    }],
  },
  previous: null,
  generatedAt: new Date('2026-09-01T12:00:00.000Z'),
  copy: workbookCopy,
  accountLabels: [],
  categoryLabels: [],
  categoryLabel: () => 'Groceries',
}
