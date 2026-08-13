import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ErrorState } from './ErrorState'

describe('ErrorState', () => {
  it('shows the title/message with alert semantics by default (danger tone)', () => {
    render(<ErrorState title="Something went wrong">Please try again.</ErrorState>)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong')
    expect(alert).toHaveTextContent('Please try again.')
  })

  it('uses status semantics (not alert) for the warning tone', () => {
    render(
      <ErrorState tone="warning" title="Partial data">
        Some information may be out of date.
      </ErrorState>,
    )
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('renders retry as a real button and fires onRetry', async () => {
    const onRetry = vi.fn()
    render(
      <ErrorState title="Failed to load" onRetry={onRetry} retryLabel="Try again">
        Network error.
      </ErrorState>,
    )
    const retry = screen.getByRole('button', { name: 'Try again' })
    await userEvent.click(retry)
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('renders the link action as a real link, not a button, keyboard-reachable', () => {
    render(
      <MemoryRouter>
        <ErrorState title="Not found" linkTo="/app/today" linkLabel="Go home">
          This item no longer exists.
        </ErrorState>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Go home' })
    expect(link.tagName).toBe('A')
    link.focus()
    expect(link).toHaveFocus()
  })

  it('renders with neither retry nor link when neither is provided', () => {
    render(<ErrorState title="Error">Details.</ErrorState>)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
