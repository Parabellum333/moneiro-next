import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PageHeader } from './PageHeader'

describe('PageHeader', () => {
  it('renders an accessible h1 title by default', () => {
    render(<PageHeader title="Accounts" />)
    const heading = screen.getByRole('heading', { level: 1, name: 'Accounts' })
    expect(heading.tagName).toBe('H1')
  })

  it('renders h2 when as="h2" is passed', () => {
    render(<PageHeader title="Section title" as="h2" />)
    const heading = screen.getByRole('heading', { level: 2, name: 'Section title' })
    expect(heading.tagName).toBe('H2')
  })

  it('renders an optional description', () => {
    render(<PageHeader title="Accounts" description="Manage your accounts and balances" />)
    screen.getByText('Manage your accounts and balances')
  })

  it('renders actions without duplicating the heading', () => {
    render(<PageHeader title="Accounts" actions={<button type="button">Add account</button>} />)
    expect(screen.getAllByRole('heading', { name: 'Accounts' })).toHaveLength(1)
    screen.getByRole('button', { name: 'Add account' })
  })
})
