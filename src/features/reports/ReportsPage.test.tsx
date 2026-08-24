import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReportsViewProps } from './ReportsView'
import { reportFixtureCurrent, reportFixturePrevious } from './reportFixtures'

const state = vi.hoisted(() => ({
  mode: 'advanced' as 'simple' | 'advanced',
  role: 'owner' as 'owner' | 'viewer' | null,
  viewProps: null as ReportsViewProps | null,
  filters: [] as unknown[],
  createBlob: vi.fn(async () => new Blob(['xlsx'])),
  download: vi.fn(),
}))

const query = <T,>(data: T) => ({
  data, isLoading: false, isError: false, refetch: vi.fn(async () => undefined),
})

vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => '2026-08-24',
}))
vi.mock('@/features/displayMode/useDisplayMode', () => ({
  useDisplayMode: () => ({ mode: state.mode }),
}))
vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => query('hh-1'),
  useAccounts: () => query([
    { id: 'a1', name: 'Daily', currency: 'RON', is_archived: false },
  ]),
  useCategories: () => query([
    { id: 'c1', key: 'groceries', name: null, is_archived: false },
  ]),
  useHouseholdRole: () => query(state.role),
}))
vi.mock('./useReports', () => ({
  useReportDataset: (filters: unknown) => {
    state.filters.push(filters)
    const range = filters as { dateFrom?: string } | null
    return query(range?.dateFrom === '2026-06-26' ? reportFixturePrevious : reportFixtureCurrent)
  },
}))
vi.mock('./reportWorkbook', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./reportWorkbook')>()
  return { ...actual, createReportWorkbookBlob: state.createBlob }
})
vi.mock('@/features/dataExport/exportService', () => ({ downloadBlob: state.download }))
vi.mock('./ReportsView', () => ({
  ReportsView: (props: ReportsViewProps) => {
    state.viewProps = props
    return (
      <div>
        <span data-testid="mode">{props.mode}</span>
        <button onClick={() => props.onComparisonChange(true)}>compare</button>
        <button onClick={props.onExport}>export</button>
      </div>
    )
  },
}))

import { ReportsPage } from './ReportsPage'

describe('ReportsPage — Gate 28 container boundaries', () => {
  beforeEach(() => {
    state.mode = 'advanced'
    state.role = 'owner'
    state.viewProps = null
    state.filters = []
    state.createBlob.mockClear()
    state.download.mockClear()
  })

  it('requests the same bounded 30-day dataset regardless of display mode', () => {
    state.mode = 'simple'
    render(<ReportsPage />)
    expect(screen.getByTestId('mode')).toHaveTextContent('simple')
    expect(state.filters[0]).toMatchObject({
      householdId: 'hh-1', dateFrom: '2026-07-26', dateTo: '2026-08-24',
    })
    expect(state.filters[1]).toBeNull()
  })

  it('loads the equal-length prior range only after comparison is enabled', async () => {
    render(<ReportsPage />)
    await userEvent.click(screen.getByRole('button', { name: 'compare' }))
    await waitFor(() => expect(state.filters.some((value) =>
      (value as { dateFrom?: string } | null)?.dateFrom === '2026-06-26',
    )).toBe(true))
    expect(state.viewProps?.previous).toBe(reportFixturePrevious)
  })

  it('fails export closed for viewers and creates a local workbook only for the owner', async () => {
    const { rerender } = render(<ReportsPage />)
    expect(state.viewProps?.canExport).toBe(true)
    await act(async () => state.viewProps?.onExport())
    await waitFor(() => expect(state.createBlob).toHaveBeenCalledOnce())
    expect(state.download).toHaveBeenCalledWith(
      expect.any(Blob),
      'moneiro-reports_2026-07-26_2026-08-24.xlsx',
    )

    state.role = 'viewer'
    rerender(<ReportsPage />)
    expect(state.viewProps?.canExport).toBe(false)
    state.createBlob.mockClear()
    await act(async () => state.viewProps?.onExport())
    expect(state.createBlob).not.toHaveBeenCalled()
  })
})
