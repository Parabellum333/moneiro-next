import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { PasswordInput } from './PasswordInput'

/**
 * Security Gate 5S.4b.1 — regression coverage for the aria-describedby bug:
 * the hint is only rendered when there's no error, so its id must never be
 * referenced by aria-describedby unless it actually resolves to an element
 * in the DOM.
 */
function describedByIds(input: HTMLInputElement): string[] {
  return (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
}

describe('PasswordInput — aria-describedby', () => {
  it('normal state: references the hint element, which exists', () => {
    const { container } = render(
      <PasswordInput label="Password" hint="Use 8-72 characters." />,
    )
    const input = container.querySelector('input') as HTMLInputElement
    const ids = describedByIds(input)
    expect(ids.length).toBeGreaterThan(0)
    for (const id of ids) {
      expect(container.querySelector(`[id="${id}"]`)).not.toBeNull()
    }
    expect(container.querySelector('p')?.textContent).toBe('Use 8-72 characters.')
  })

  it('error state: references only the error element — no dangling reference to a hint that is not rendered', () => {
    const { container } = render(
      <PasswordInput label="Password" hint="Use 8-72 characters." error="Too short." />,
    )
    const input = container.querySelector('input') as HTMLInputElement
    const ids = describedByIds(input)
    expect(ids.length).toBeGreaterThan(0)
    // Every id aria-describedby points to must resolve to a real element —
    // this is the exact assertion that would have caught the bug, where the
    // hint's id was still listed while only the error <p> was rendered.
    for (const id of ids) {
      expect(container.querySelector(`[id="${id}"]`)).not.toBeNull()
    }
    // Only the error message is rendered, and it is the one referenced.
    expect(container.querySelectorAll('p')).toHaveLength(1)
    const errorEl = container.querySelector('p')
    expect(errorEl).toHaveAttribute('role', 'alert')
    expect(errorEl?.textContent).toBe('Too short.')
    expect(ids).toContain(errorEl?.getAttribute('id'))
  })

  it('neither hint nor error: aria-describedby is absent', () => {
    const { container } = render(<PasswordInput label="Password" />)
    const input = container.querySelector('input') as HTMLInputElement
    expect(input.hasAttribute('aria-describedby')).toBe(false)
    expect(container.querySelector('p')).toBeNull()
  })
})
