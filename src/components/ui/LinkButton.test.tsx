import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LinkButton } from './LinkButton'

describe('LinkButton', () => {
  it('renders a real link, not a button', () => {
    render(
      <MemoryRouter>
        <LinkButton to="/app/settings">Open settings</LinkButton>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Open settings' })
    expect(link.tagName).toBe('A')
    expect(link).toHaveAttribute('href', '/app/settings')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('is keyboard-focusable', () => {
    render(
      <MemoryRouter>
        <LinkButton to="/app/money">Go to Money</LinkButton>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Go to Money' })
    link.focus()
    expect(link).toHaveFocus()
  })
})
