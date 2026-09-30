import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import {
  reportFixtureCurrent,
  reportFixturePrevious,
  reportFixtureSelection,
} from './reportFixtures'
import { ReportsView } from './ReportsView'
import type { ReportsViewProps } from './ReportsView'

function props(overrides: Partial<ReportsViewProps> = {}): ReportsViewProps {
  return {
    mode: 'advanced',
    language: 'en',
    draft: reportFixtureSelection,
    applied: reportFixtureSelection,
    current: reportFixtureCurrent,
    previous: null,
    comparisonEnabled: false,
    accounts: [{ value: 'checking', label: 'Daily checking' }],
    categories: [{ value: 'groceries', label: 'Groceries' }],
    currencies: [{ value: 'EUR', label: 'EUR' }, { value: 'RON', label: 'RON' }],
    isLoading: false,
    isError: false,
    filterDataError: false,
    canExport: true,
    exportAccessKnown: true,
    exportState: 'idle',
    categoryLabel: (row) => row.categoryName ?? row.categoryKey ?? 'Uncategorized',
    onDraftChange: vi.fn(),
    onApply: vi.fn(),
    onReset: vi.fn(),
    onComparisonChange: vi.fn(),
    onRetry: vi.fn(),
    onExport: vi.fn(),
    ...overrides,
  }
}

describe('ReportsView — Gate 28 product surface', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('keeps the same exact per-currency overview in Simple and Advanced', () => {
    const { container, rerender } = render(<ReportsView {...props({ mode: 'simple' })} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible()
    expect(screen.getByText('18,400 RON')).toBeVisible()
    expect(screen.getByText('2,400 EUR')).toBeVisible()
    expect(screen.getAllByText('Income')[0]?.closest('[role="img"]')).toBeNull()
    expect(screen.queryByText('Advanced filters')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Export spreadsheet' })).not.toBeInTheDocument()

    rerender(<ReportsView {...props({ mode: 'advanced' })} />)
    expect(screen.getByText('18,400 RON')).toBeVisible()
    expect(screen.getByText('2,400 EUR')).toBeVisible()
    expect(screen.getByText('Advanced filters')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Export spreadsheet' })).toBeEnabled()
    // Gate 34 — stored ISO days render localized (period line + ending net-worth cards), never raw.
    // endingNetWorth keeps only the latest day per dataset, hence 3x Aug 24. Jul 26 is the
    // period start, plus (Track C, CI-A9) each currency's "change since" line.
    expect(screen.getAllByText(/Jul 26, 2026/)).toHaveLength(3)
    expect(container.querySelectorAll('[data-net-worth-change]')).toHaveLength(2)
    expect(screen.getAllByText(/Aug 24, 2026/)).toHaveLength(3)
    expect(container.textContent ?? '').not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/)
  })

  it('does not misrepresent an error as an empty report and exposes retry', async () => {
    const onRetry = vi.fn()
    render(<ReportsView {...props({ current: null, isError: true, onRetry })} />)
    expect(screen.getByText('Reports could not be loaded')).toBeVisible()
    expect(screen.queryByText('No report activity in this period')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('keeps report results visible when supporting filters fail and retries only that data', async () => {
    const onRetryFilterData = vi.fn()
    render(<ReportsView {...props({ filterDataError: true, onRetryFilterData })} />)

    expect(screen.getByText('18,400 RON')).toBeVisible()
    expect(screen.getByText('Some account or category filter labels could not be loaded. The report itself is still available.')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetryFilterData).toHaveBeenCalledOnce()
  })

  it('keeps a cached report visible when its background refresh fails', async () => {
    const onRetry = vi.fn()
    render(<ReportsView {...props({ staleDataError: true, onRetry })} />)

    expect(screen.getByText('18,400 RON')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('applies the explicit status to summaries without changing net worth', () => {
    const pending = { ...reportFixtureSelection, status: 'pending' as const }
    render(<ReportsView {...props({ draft: pending, applied: pending })} />)
    expect(screen.getByText('315.5 RON')).toBeVisible()
    expect(screen.getAllByText('42 EUR')).toHaveLength(2)
    expect(screen.getByText('39,931.68 RON')).toBeVisible()
    expect(screen.getByText(/not changed by category or transaction-status filters/i)).toBeVisible()
  })

  it('shows equal-length prior values only when comparison is selected', () => {
    render(<ReportsView {...props({
      comparisonEnabled: true,
      previous: reportFixturePrevious,
    })} />)
    expect(screen.getByText(/Jun 26, 2026/)).toBeVisible()
    expect(screen.getByText('17,800 RON')).toBeVisible()
    expect(screen.getByText('2,350 EUR')).toBeVisible()
  })

  it('shows each category change versus the comparison period (Track C, CI-A5)', () => {
    const { container } = render(<ReportsView {...props({
      comparisonEnabled: true,
      previous: {
        ...reportFixturePrevious,
        spending: [
          { categoryId: 'groceries', categoryKey: 'groceries', categoryName: null, currency: 'RON', status: 'cleared', expenseAmount: '800.0000', transactionCount: 5, firstOccurredAt: '2026-07-01', lastOccurredAt: '2026-07-20' },
        ],
      },
    })} />)
    expect(container.querySelectorAll('[data-category-delta="down"]')).toHaveLength(1)
    expect(screen.getByText(/less than in the previous period/)).toBeInTheDocument()
    // Housing and travel were absent before: their whole amount is the change.
    expect(container.querySelectorAll('[data-category-delta="up"]')).toHaveLength(2)
  })

  it('hides category changes without a comparison period', () => {
    const { container } = render(<ReportsView {...props()} />)
    expect(container.querySelector('[data-category-delta]')).toBeNull()
  })

  it('lets the user watch a category for Today, never the uncategorized row', async () => {
    const user = userEvent.setup()
    const onToggleWatch = vi.fn()
    render(<ReportsView {...props({ watchedCategories: new Set(['housing']), onToggleWatch })} />)
    const stars = screen.getAllByRole('button', { name: /watch/i })
    expect(stars).toHaveLength(3)
    expect(screen.getByRole('button', { name: /Stop watching/ })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: /^Watch groceries/i }))
    expect(onToggleWatch).toHaveBeenCalledWith('groceries')
  })

  it('fails export closed for a viewer while keeping every report value visible', () => {
    render(<ReportsView {...props({ canExport: false })} />)
    expect(screen.queryByRole('button', { name: 'Export spreadsheet' })).not.toBeInTheDocument()
    expect(screen.getByText('Spreadsheet export is available to the household owner.')).toBeVisible()
    expect(screen.getByText('18,400 RON')).toBeVisible()
  })
})
