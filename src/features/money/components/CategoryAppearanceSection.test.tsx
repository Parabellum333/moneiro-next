import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import type { CategoryView } from '@/features/finance/model'
import { CATEGORY_COLOR_KEYS, CATEGORY_ICON_KEYS, categoryVisual } from '@/features/finance/categoryVisuals'
import { CategoryAppearanceView } from './CategoryAppearanceSection'

/** Track C, CI-C10 — category icons and colours. */

const categories: CategoryView[] = [
  { id: 'g', key: 'groceries', name: null, kind: 'expense', is_default: true, is_essential: true, is_archived: false },
  { id: 'c', key: null, name: 'Cafea', kind: 'expense', is_default: false, is_essential: false, is_archived: false, icon: 'coffee', color: 'amber' },
  { id: 'old', key: null, name: 'Vechi', kind: 'expense', is_default: false, is_essential: false, is_archived: true },
]

describe('category visuals', () => {
  it('uses the stored choice, else a default from the system key, else by kind', () => {
    expect(categoryVisual(categories[1]!)).toEqual({ icon: 'coffee', color: 'amber' })
    expect(categoryVisual(categories[0]!)).toEqual({ icon: 'shopping-cart', color: 'green' })
    expect(categoryVisual({ key: null, kind: 'income' })).toEqual({ icon: 'wallet', color: 'green' })
    expect(categoryVisual({ key: null, kind: 'expense', icon: 'rocket', color: '#f00' })).toEqual({
      icon: 'circle-ellipsis',
      color: 'slate',
    })
  })

  it('offers exactly the keys the database allows', () => {
    const sql = readFileSync(
      join(process.cwd(), 'supabase/migrations/20260930180000_category_visuals.sql'),
      'utf8',
    )
    for (const key of CATEGORY_ICON_KEYS) expect(sql).toContain(`'${key}'`)
    for (const key of CATEGORY_COLOR_KEYS) expect(sql).toContain(`'${key}'`)
    const allowedIcons = sql.match(/icon in \(([\s\S]*?)\)/)![1]!.match(/'[^']+'/g)!
    expect(allowedIcons).toHaveLength(CATEGORY_ICON_KEYS.length)
  })
})

describe('CategoryAppearanceView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  const renderView = (canWrite = true) => {
    const onSave = vi.fn(async () => {})
    const view = renderWithProviders(
      <CategoryAppearanceView categories={categories} canWrite={canWrite} isSaving={false} saveError={false} onSave={onSave} />,
    )
    return { ...view, onSave }
  }

  it('lists active categories with their look and saves a new choice', async () => {
    const { onSave, container } = renderView()
    expect(screen.getAllByText('Cafea').length).toBeGreaterThan(0)
    expect(screen.queryByText('Vechi')).toBeNull()
    expect(container.querySelector('[data-category-icon="coffee"][data-category-color="amber"]')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Change appearance Cafea/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Music' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Violet' }))
    expect(screen.getByRole('radio', { name: 'Music' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(categories[1], { icon: 'music', color: 'violet' }))
  })

  it('can go back to the default look', async () => {
    const { onSave } = renderView()
    fireEvent.click(screen.getByRole('button', { name: /Change appearance Cafea/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to default' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(categories[1], { icon: null, color: null }))
  })

  it('is read-only for a viewer', () => {
    renderView(false)
    expect(screen.queryByRole('button', { name: /Change appearance/ })).toBeNull()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderView()
    await expectNoA11yViolations(container, 'money:category-appearance')
  })
})
