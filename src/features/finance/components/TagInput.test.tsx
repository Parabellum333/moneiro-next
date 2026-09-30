import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import { TagInput } from './TagInput'

/** Track C, CI-C2 — the tag field. */

function Harness({ initial = [] as string[], onChange = vi.fn() }) {
  const [tags, setTags] = useState(initial)
  return (
    <TagInput
      tags={tags}
      onChange={(next) => {
        setTags(next)
        onChange(next)
      }}
    />
  )
}

describe('TagInput', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('adds normalized tags on Enter and comma, once each', () => {
    const onChange = vi.fn()
    renderWithProviders(<Harness onChange={onChange} />)
    const input = screen.getByLabelText('Tags')
    fireEvent.change(input, { target: { value: 'Vacanță Brașov' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(input, { target: { value: 'work,' } })
    fireEvent.change(input, { target: { value: 'WORK' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(['vacanță-brașov', 'work'])
    expect(screen.getByText('#vacanță-brașov')).toBeInTheDocument()
  })

  it('removes a tag with its button or Backspace on an empty field', () => {
    const onChange = vi.fn()
    renderWithProviders(<Harness initial={['a', 'b', 'c']} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag b' }))
    expect(onChange).toHaveBeenLastCalledWith(['a', 'c'])
    fireEvent.keyDown(screen.getByLabelText('Tags'), { key: 'Backspace' })
    expect(onChange).toHaveBeenLastCalledWith(['a'])
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderWithProviders(<Harness initial={['vacanta']} />)
    await expectNoA11yViolations(container, 'money:tag-input')
  })
})
