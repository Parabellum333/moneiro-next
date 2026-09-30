import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import i18n from '@/i18n'
import { AiView } from './AiView'
import { explainInsight } from './insightEngine'
import type { InsightContext, InsightQuestion } from './insightModel'

function context(): InsightContext {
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
          exclusions: [],
        },
      },
    },
    overdueObligations: {
      status: 'ready',
      data: {
        items: [],
        totalCount: 0,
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
            allocation_id: 'a1',
            period_id: 'p1',
            category_id: 'groceries',
            month: '2026-08-01',
            currency: 'RON',
            planned: '2500.0000',
            spent_cleared: '1620.4000',
            spent_pending: '125.0000',
            remaining: '754.6000',
            unconverted_count: 0,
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

function Experience({
  initial = 'safe_to_spend',
  source = context(),
  onRetry,
}: {
  initial?: InsightQuestion
  source?: InsightContext
  onRetry?: () => void
}) {
  const [question, setQuestion] = useState<InsightQuestion>(initial)
  return (
    <MemoryRouter>
      <AiView
        question={question}
        insight={explainInsight(question, source)}
        onQuestionChange={setQuestion}
        categoryLabels={{ groceries: 'Groceries' }}
        debtPicker={{
          value: 'mortgage',
          options: [
            { value: 'mortgage', label: 'Home mortgage' },
            { value: 'card', label: 'Credit card' },
          ],
          onChange: () => undefined,
        }}
        onRetry={onRetry}
      />
    </MemoryRouter>
  )
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('Gate 30 Moneiro AI view', () => {
  it('renders the approved name, five bounded preset questions and explicit read-only boundary', () => {
    render(<Experience />)

    expect(
      screen.getByRole('heading', { level: 1, name: 'Moneiro AI' }),
    ).toBeVisible()
    expect(screen.getByText('Read-only')).toBeVisible()
    expect(
      within(
        screen.getByRole('group', { name: 'Moneiro AI preset questions' }),
      ).getAllByRole('button'),
    ).toHaveLength(5)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(document.querySelector('[contenteditable="true"]')).toBeNull()
  })

  it('shows exact authoritative Safe-to-Spend facts and the real source link', () => {
    render(<Experience />)

    expect(screen.getByText(/10,200/)).toHaveTextContent('RON')
    expect(screen.getByText(/18,400/)).toHaveTextContent('RON')
    expect(screen.getByRole('link', { name: 'Open source view' })).toHaveAttribute(
      'href',
      '/app/plans?tab=overview',
    )
  })

  it('switches to per-currency cash flow without creating a combined total', () => {
    render(<Experience />)

    fireEvent.click(
      screen.getByRole('button', { name: 'What does my cash flow show?' }),
    )
    expect(screen.getByText(/2,400/)).toBeVisible()
    expect(screen.getByText('EUR')).toBeVisible()
    expect(screen.getByText(/18,400/)).toHaveTextContent('RON')
    expect(screen.getByText(/Each currency remains separate/)).toBeVisible()
    expect(screen.queryByText('20,800')).not.toBeInTheDocument()
  })

  it('renders offline, incomplete and missing sources without fallback facts', () => {
    for (const [reason, title] of [
      ['source_offline', 'This explanation is unavailable offline'],
      ['source_incomplete', 'The source is not complete yet'],
    ] as const) {
      const source: InsightContext = {
        safeToSpend: { status: 'unavailable', reason },
      }
      const { unmount } = render(<Experience source={source} />)
      expect(screen.getByText(title)).toBeVisible()
      expect(screen.queryByTestId('ai-safe-to-spend')).not.toBeInTheDocument()
      unmount()
    }

    render(<Experience source={{}} />)
    expect(screen.getByText('There is no source calculation yet')).toBeVisible()
    expect(screen.queryByTestId('ai-safe-to-spend')).not.toBeInTheDocument()
  })

  it('renders a recoverable source error with a real retry action', async () => {
    const onRetry = vi.fn()
    render(
      <Experience
        source={{ safeToSpend: { status: 'unavailable', reason: 'source_error' } }}
        onRetry={onRetry}
      />,
    )

    expect(screen.getByText('The source could not be loaded')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('renders a debt selector and labels the authoritative schedule as an estimate', () => {
    render(<Experience initial="debt_interest" />)

    expect(screen.getByLabelText('Debt account')).toHaveValue('mortgage')
    expect(screen.getByText(/1,180\.25/)).toHaveTextContent('RON')
    expect(screen.getByText(/schedule is an estimate/i)).toBeVisible()
  })

  it('renders empty overdue and budget outputs truthfully', () => {
    const source = context()
    source.budgetProgress = { status: 'ready', data: { rows: [] } }
    const { unmount } = render(
      <Experience initial="overdue_obligations" source={source} />,
    )
    expect(screen.getByText(/No overdue obligation/)).toBeVisible()
    unmount()

    render(<Experience initial="budget_progress" source={source} />)
    expect(
      screen.getByText('The active budget has no allocations yet.'),
    ).toBeVisible()
  })
})
