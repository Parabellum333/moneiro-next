import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import { EMPTY_FILTERS } from '../transactionFilters'
import type { SavedView } from '../savedViews'
import { SavedViewsBar } from './SavedViewsBar'

/** Track C, CI-C9 — saving and applying Transactions views. */

const food = { ...EMPTY_FILTERS, categoryId: 'food' }
const views: SavedView[] = [{ id: 'v1', name: 'Food', filters: food }]

function renderBar(filters = EMPTY_FILTERS, saved: SavedView[] = views) {
  const onApply = vi.fn()
  const onSave = vi.fn()
  const view = renderWithProviders(
    <SavedViewsBar filters={filters} onApply={onApply} views={saved} onSave={onSave} newId={() => 'new'} />,
  )
  return { ...view, onApply, onSave }
}

describe('SavedViewsBar', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('renders nothing with no views and no filters', () => {
    const { container } = renderBar(EMPTY_FILTERS, [])
    expect(container.querySelector('[data-money-section="saved-views"]')).toBeNull()
  })

  it('applies a view and marks the active one', () => {
    const { onApply } = renderBar()
    fireEvent.click(screen.getByRole('button', { name: 'Food' }))
    expect(onApply).toHaveBeenCalledWith(food)
    renderBar(food)
    expect(screen.getAllByRole('button', { name: 'Food' }).at(-1)).toHaveAttribute('aria-pressed', 'true')
  })

  it('saves the current filters under a name', () => {
    const card = { ...EMPTY_FILTERS, accountId: 'card' }
    const { onSave } = renderBar(card)
    fireEvent.click(screen.getByRole('button', { name: 'Save this view' }))
    fireEvent.change(screen.getByLabelText('View name'), { target: { value: 'Card' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith([...views, { id: 'new', name: 'Card', filters: card }])
  })

  it('refuses a duplicate name and offers no save for already saved filters', () => {
    const { onSave } = renderBar({ ...EMPTY_FILTERS, accountId: 'card' })
    fireEvent.click(screen.getByRole('button', { name: 'Save this view' }))
    fireEvent.change(screen.getByLabelText('View name'), { target: { value: 'food' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText(/Enter a new name/)).toBeInTheDocument()
  })

  it('deletes a view', () => {
    const { onSave } = renderBar()
    fireEvent.click(screen.getByRole('button', { name: 'Delete the view “Food”' }))
    expect(onSave).toHaveBeenCalledWith([])
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderBar({ ...EMPTY_FILTERS, accountId: 'card' })
    await expectNoA11yViolations(container, 'money:saved-views')
  })
})
