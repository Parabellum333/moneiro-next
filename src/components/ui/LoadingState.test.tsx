import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { LoadingState } from './LoadingState'

describe('LoadingState', () => {
  it('exposes a status role with the given label, announced once', () => {
    render(<LoadingState label="Loading your accounts" />)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Loading your accounts')
    expect(status).toHaveAttribute('aria-live', 'polite')
  })

  it('hides the spinner icon from assistive tech', () => {
    render(<LoadingState label="Loading" />)
    const status = screen.getByRole('status')
    const icon = status.querySelector('svg')
    expect(icon).toHaveAttribute('aria-hidden', 'true')
  })

  it('renders only one status region (no duplicate announcements)', () => {
    render(<LoadingState label="Loading" />)
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })
})
