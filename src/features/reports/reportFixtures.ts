import type { ReportDataset, ReportSelection } from './reportModel'

export const reportFixtureSelection: ReportSelection = {
  dateFrom: '2026-07-26',
  dateTo: '2026-08-24',
  accountIds: [],
  categoryIds: [],
  currencies: [],
  status: 'cleared',
}

export const reportFixtureCurrent: ReportDataset = {
  cashFlow: [
    { reportDate: '2026-07-28', currency: 'EUR', status: 'cleared', incomeAmount: '2400.0000', expenseAmount: '0.0000', transactionCount: 1 },
    { reportDate: '2026-08-03', currency: 'EUR', status: 'cleared', incomeAmount: '0.0000', expenseAmount: '86.4500', transactionCount: 2 },
    { reportDate: '2026-08-18', currency: 'EUR', status: 'pending', incomeAmount: '0.0000', expenseAmount: '42.0000', transactionCount: 1 },
    { reportDate: '2026-07-30', currency: 'RON', status: 'cleared', incomeAmount: '18400.0000', expenseAmount: '0.0000', transactionCount: 1 },
    { reportDate: '2026-08-04', currency: 'RON', status: 'cleared', incomeAmount: '0.0000', expenseAmount: '1268.3200', transactionCount: 7 },
    { reportDate: '2026-08-20', currency: 'RON', status: 'pending', incomeAmount: '0.0000', expenseAmount: '315.5000', transactionCount: 2 },
  ],
  spending: [
    { categoryId: 'groceries', categoryKey: 'groceries', categoryName: null, currency: 'RON', status: 'cleared', expenseAmount: '684.5000', transactionCount: 4, firstOccurredAt: '2026-08-01', lastOccurredAt: '2026-08-19' },
    { categoryId: 'housing', categoryKey: 'housing', categoryName: null, currency: 'RON', status: 'cleared', expenseAmount: '583.8200', transactionCount: 3, firstOccurredAt: '2026-08-04', lastOccurredAt: '2026-08-04' },
    { categoryId: 'travel', categoryKey: 'travel', categoryName: null, currency: 'EUR', status: 'cleared', expenseAmount: '86.4500', transactionCount: 2, firstOccurredAt: '2026-08-03', lastOccurredAt: '2026-08-03' },
    { categoryId: null, categoryKey: null, categoryName: null, currency: 'EUR', status: 'pending', expenseAmount: '42.0000', transactionCount: 1, firstOccurredAt: '2026-08-18', lastOccurredAt: '2026-08-18' },
  ],
  netWorth: [
    { reportDate: '2026-07-26', currency: 'EUR', netWorth: '5100.0000', accountCount: 1, effectCount: 4 },
    { reportDate: '2026-08-24', currency: 'EUR', netWorth: '7413.5500', accountCount: 1, effectCount: 7 },
    { reportDate: '2026-07-26', currency: 'RON', netWorth: '22800.0000', accountCount: 3, effectCount: 18 },
    { reportDate: '2026-08-24', currency: 'RON', netWorth: '39931.6800', accountCount: 3, effectCount: 31 },
  ],
}

export const reportFixturePrevious: ReportDataset = {
  cashFlow: [
    { reportDate: '2026-07-02', currency: 'EUR', status: 'cleared', incomeAmount: '2350.0000', expenseAmount: '121.3000', transactionCount: 4 },
    { reportDate: '2026-07-08', currency: 'RON', status: 'cleared', incomeAmount: '17800.0000', expenseAmount: '1540.0000', transactionCount: 8 },
  ],
  spending: [],
  netWorth: [],
}
