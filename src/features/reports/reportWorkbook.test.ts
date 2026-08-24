import { describe, expect, it } from 'vitest'
import { buildReportWorkbook, reportWorkbookFilename } from './reportWorkbook'
import { workbookInput } from './reportWorkbook.testFixture'

describe('Gate 28 report workbook', () => {
  it('builds four bounded allowlisted sheets with frozen headers', () => {
    const sheets = buildReportWorkbook(workbookInput)
    expect(sheets.map((sheet) => sheet.sheet)).toEqual(['Summary', 'Cash Flow', 'Categories', 'Net Worth'])
    expect(sheets).toHaveLength(4)
    expect(sheets.map((sheet) => sheet.stickyRowsCount)).toEqual([12, 1, 1, 1])
  })

  it('keeps money as exact text while typing dates and counts', () => {
    const sheets = buildReportWorkbook(workbookInput)
    const cash = sheets[1]!.data[1]!
    expect(cash[0]).toMatchObject({ type: Date, format: 'yyyy-mm-dd' })
    expect(cash[3]).toMatchObject({ value: '9007199254740993.1234', type: String, format: '@' })
    expect(cash[5]).toBe(2)
    expect(sheets[2]!.data[1]![0]).toBe('Groceries')
  })

  it('exports only the selected cash-flow and category status', () => {
    const sheets = buildReportWorkbook({
      ...workbookInput,
      current: {
        ...workbookInput.current,
        cashFlow: [
          ...workbookInput.current.cashFlow,
          { ...workbookInput.current.cashFlow[0]!, status: 'pending' },
        ],
        spending: [
          ...workbookInput.current.spending,
          { ...workbookInput.current.spending[0]!, status: 'pending' },
        ],
      },
    })
    expect(sheets[1]!.data).toHaveLength(2)
    expect(sheets[2]!.data).toHaveLength(2)
  })

  it('uses a deterministic, path-safe filename', () => {
    expect(reportWorkbookFilename(workbookInput.selection)).toBe(
      'moneiro-reports_2026-08-01_2026-08-31.xlsx',
    )
  })
})
