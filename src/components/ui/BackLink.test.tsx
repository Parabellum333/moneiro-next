import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { BackLink } from './BackLink'

describe('BackLink', () => {
  it('renders a real link with the correct destination and accessible name', () => {
    render(
      <MemoryRouter>
        <BackLink to="/app/money">Back to accounts</BackLink>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Back to accounts' })
    expect(link.tagName).toBe('A')
    expect(link).toHaveAttribute('href', '/app/money')
  })

  it('is keyboard-focusable (real navigation, not a button)', () => {
    render(
      <MemoryRouter>
        <BackLink to="/app/plans">Back to plans</BackLink>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Back to plans' })
    link.focus()
    expect(link).toHaveFocus()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('hides the decorative arrow icon from assistive tech', () => {
    render(
      <MemoryRouter>
        <BackLink to="/app/money">Back to accounts</BackLink>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Back to accounts' })
    const icon = link.querySelector('svg')
    expect(icon).toHaveAttribute('aria-hidden', 'true')
  })
})
