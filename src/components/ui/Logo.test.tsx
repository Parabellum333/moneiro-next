import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Logo } from './Logo'

describe('AVOREL brand identity', () => {
  it('renders one accessible product mark and wordmark', () => {
    render(<Logo />)
    expect(screen.getByRole('img', { name: 'AVOREL' })).toBeInTheDocument()
    expect(screen.getByText('avorel')).toBeInTheDocument()
    expect(screen.getAllByRole('img')).toHaveLength(1)
  })

  it('provides an accessible symbol without duplicate text', () => {
    render(<Logo variant="symbol" />)
    expect(screen.getByRole('img', { name: 'AVOREL' })).toBeInTheDocument()
    expect(screen.queryByText('avorel')).not.toBeInTheDocument()
  })

  it('keeps caller-provided accessible labels', () => {
    render(<Logo variant="mono" title="Home" />)
    expect(screen.getByRole('img', { name: 'Home' })).toBeInTheDocument()
  })
})
