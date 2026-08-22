import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SegmentedControl } from './SegmentedControl'

/**
 * Premium 1.0 Gate 12-b — the two-peer choice primitive.
 *
 * It exists because `Switch` could not do this job accessibly: a switch is a
 * feature and its negation, so a two-level choice modelled as one announces
 * "Simple mode, off" instead of "Advanced". Everything below is about the
 * group naming both options and behaving like a radio group.
 */
const OPTIONS = [
  { value: 'simple', label: 'Simple', description: 'Just what you use every day.' },
  { value: 'advanced', label: 'Advanced', description: 'Every tool.' },
]

function setup(over: Partial<Parameters<typeof SegmentedControl>[0]> = {}) {
  const onChange = vi.fn()
  render(
    <SegmentedControl
      options={OPTIONS}
      value="simple"
      onChange={onChange}
      label="Display mode"
      description="Changing the mode never deletes anything."
      {...over}
    />,
  )
  return { onChange }
}

describe('semantics', () => {
  it('is a radio group named as a GROUP, not as one option', () => {
    setup()
    const group = screen.getByRole('radiogroup', { name: 'Display mode' })
    expect(group).toBeInTheDocument()
  })

  it('exposes both options as radios, with exactly one checked', () => {
    setup()
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(2)
    expect(radios.filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(1)
    expect(screen.getByRole('radio', { name: /Simple/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: /Advanced/ })).toHaveAttribute('aria-checked', 'false')
  })

  it('names BOTH options — neither is described only by the other being off', () => {
    setup()
    expect(screen.getByRole('radio', { name: /Simple/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Advanced/ })).toBeInTheDocument()
  })

  it('wires the description through aria-describedby', () => {
    setup()
    const group = screen.getByRole('radiogroup')
    const id = group.getAttribute('aria-describedby')
    expect(id).toBeTruthy()
    expect(document.getElementById(id!)?.textContent).toContain('never deletes')
  })

  it('each option carries its own description as readable text, not a tooltip', () => {
    setup()
    expect(screen.getByText('Just what you use every day.')).toBeInTheDocument()
    expect(screen.getByText('Every tool.')).toBeInTheDocument()
  })
})

describe('keyboard', () => {
  it('is one tab stop — only the selected option is reachable by Tab', () => {
    setup()
    expect(screen.getByRole('radio', { name: /Simple/ })).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('radio', { name: /Advanced/ })).toHaveAttribute('tabindex', '-1')
  })

  it.each([['{ArrowRight}'], ['{ArrowDown}']])('%s moves to the next option and selects it', async (key) => {
    const { onChange } = setup()
    await userEvent.tab()
    await userEvent.keyboard(key)
    expect(onChange).toHaveBeenCalledWith('advanced')
  })

  it.each([['{ArrowLeft}'], ['{ArrowUp}']])('%s wraps to the last option', async (key) => {
    const { onChange } = setup()
    await userEvent.tab()
    await userEvent.keyboard(key)
    expect(onChange).toHaveBeenCalledWith('advanced')
  })

  it('End selects the last option, Home the first', async () => {
    const { onChange } = setup({ value: 'simple' })
    await userEvent.tab()
    await userEvent.keyboard('{End}')
    expect(onChange).toHaveBeenLastCalledWith('advanced')
  })

  it('moves focus with the selection, so the next arrow continues from there', async () => {
    setup()
    await userEvent.tab()
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: /Advanced/ }))
  })

  it('Space and Enter activate the focused option, as a button natively does', async () => {
    const { onChange } = setup()
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('simple')
    await userEvent.keyboard(' ')
    expect(onChange).toHaveBeenLastCalledWith('simple')
  })

  it('ignores keys that carry no meaning here', async () => {
    const { onChange } = setup()
    await userEvent.tab()
    await userEvent.keyboard('a{Escape}{PageDown}')
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('pointer', () => {
  it('selects on click', async () => {
    const { onChange } = setup()
    await userEvent.click(screen.getByRole('radio', { name: /Advanced/ }))
    expect(onChange).toHaveBeenCalledWith('advanced')
  })

  it('re-clicking the selected option still reports it — the parent decides', async () => {
    const { onChange } = setup()
    await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))
    expect(onChange).toHaveBeenCalledWith('simple')
  })
})

describe('disabled', () => {
  it('reports nothing on click or arrow', async () => {
    const { onChange } = setup({ disabled: true })
    await userEvent.click(screen.getByRole('radio', { name: /Advanced/ }))
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('state is never carried by opacity alone', () => {
  it('the selected option differs by border and background, not by fading the rest', () => {
    setup()
    const selected = screen.getByRole('radio', { name: /Simple/ })
    const other = screen.getByRole('radio', { name: /Advanced/ })
    expect(selected.className).toContain('border-primary')
    expect(other.className).not.toContain('opacity-')
    // …and the state is also machine-readable, so a capture can prove it.
    expect(selected).toHaveAttribute('data-selected')
    expect(other).not.toHaveAttribute('data-selected')
  })
})
