import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClientProvider, QueryClient } from '@tanstack/react-query'
import { HouseholdGate } from '@/components/routing/HouseholdGate'
import { expectNoA11yViolations } from './a11y'

/** Premium 1.0 Gate 4b — structural a11y for a real, existing error state:
 *  HouseholdGate's retryable error (Alert + retry Button, the same pattern
 *  ProfileGate also uses). */

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ isError: true, isPending: false, isLoading: false, refetch: vi.fn() }),
}))

function renderGate() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <HouseholdGate>
        <div>content</div>
      </HouseholdGate>
    </QueryClientProvider>,
  )
}

describe('a11y — error state (HouseholdGate retry)', () => {
  it('shows a real, accessible retry action and a status/alert region', async () => {
    const { container } = renderGate()

    const alert = screen.getByRole('alert')
    expect(alert).toBeInTheDocument()
    const retry = screen.getByRole('button')
    expect(retry).toHaveAccessibleName()

    await expectNoA11yViolations(container, 'error:HouseholdGate')
  })
})
