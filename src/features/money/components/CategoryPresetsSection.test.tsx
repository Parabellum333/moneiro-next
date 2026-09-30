import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import type { CategoryView } from '@/features/finance/model'
import { CategoryPresetsSection } from './CategoryPresetsSection'

/** Track C, CI-C9 — adding a ready-made category set. */

const create = vi.hoisted(() => ({ mutateAsync: vi.fn(async () => undefined) }))
vi.mock('@/features/finance/useFinance', () => ({ useCreateCategory: () => create }))

const existing = [
  { id: 'c1', key: null, name: 'Gifts', kind: 'expense', is_default: false, is_essential: false, is_archived: false },
] as CategoryView[]

describe('CategoryPresetsSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    create.mutateAsync.mockClear()
  })

  it('adds only the missing categories of a set, named in the current language', async () => {
    renderWithProviders(<CategoryPresetsSection categories={existing} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add 4 categories — Family with kids' }))
    await waitFor(() => expect(create.mutateAsync).toHaveBeenCalledTimes(4))
    expect(create.mutateAsync).toHaveBeenCalledWith({ name: 'Childcare and school', kind: 'expense' })
    expect(create.mutateAsync).toHaveBeenCalledWith({ name: 'Child allowance', kind: 'income' })
    expect(create.mutateAsync).not.toHaveBeenCalledWith({ name: 'Gifts', kind: 'expense' })
  })

  it('shows a set as complete when every category exists', () => {
    const all = ['Equipment and software', 'Taxes and contributions', 'Accounting', 'Coworking', 'Client payments'].map(
      (name, i) => ({ ...existing[0], id: `f${i}`, name }),
    ) as CategoryView[]
    renderWithProviders(<CategoryPresetsSection categories={all} />)
    expect(screen.getByRole('button', { name: 'You already have them all — Freelancer' })).toBeDisabled()
  })
})
