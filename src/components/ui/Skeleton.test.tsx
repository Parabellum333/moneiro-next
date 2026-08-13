import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { Skeleton } from './Skeleton'

describe('Skeleton', () => {
  it('is hidden from assistive tech (purely decorative)', () => {
    const { container } = render(<Skeleton className="h-10 w-full" />)
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true')
  })

  it('renders one skeleton per call — no implicit repetition/announcement risk', () => {
    const { container } = render(
      <div>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>,
    )
    const hidden = container.querySelectorAll('[aria-hidden="true"]')
    expect(hidden).toHaveLength(3)
  })

  it('supports the circle variant', () => {
    const { container } = render(<Skeleton circle className="h-10 w-10" />)
    expect(container.firstChild).toHaveClass('rounded-full')
  })
})
