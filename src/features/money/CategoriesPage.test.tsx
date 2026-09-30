import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const state = vi.hoisted(() => ({
  categories: [] as unknown[],
  isLoading: false,
  createMutate: vi.fn(),
  archiveMutate: vi.fn(),
  restoreMutate: vi.fn(),
}))

vi.mock('@/features/finance/useFinance', () => ({
  useCategories: () => ({ data: state.categories, isLoading: state.isLoading }),
  useCreateCategory: () => ({
    mutate: state.createMutate,
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
  }),
  useArchiveCategory: () => ({
    mutate: state.archiveMutate,
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
  }),
  useRestoreCategory: () => ({
    mutate: state.restoreMutate,
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
  }),
}))

const modeState = vi.hoisted(() => ({ mode: 'advanced' as 'simple' | 'advanced' }))
// Track C, CI-C1 — the rules section has its own suite; stub it here.
vi.mock('./components/CategorizationRulesSection', () => ({
  CategorizationRulesSection: () => null,
}))
vi.mock('./components/CategoryAppearanceSection', () => ({
  CategoryAppearanceSection: () => null,
}))
vi.mock('@/features/displayMode/useDisplayMode', () => ({
  // The page only ever queries `category.archiveManagement`.
  useDisplayMode: () => ({
    mode: modeState.mode,
    isSimple: modeState.mode === 'simple',
    isVisible: () => modeState.mode === 'advanced',
  }),
}))

import { renderWithProviders } from '@/test/render'
import type { CategoryView } from '@/features/finance/model'
import { CategoriesPage } from './CategoriesPage'

function cat(over: Partial<CategoryView> & Pick<CategoryView, 'id'>): CategoryView {
  return {
    key: null,
    name: null,
    kind: 'expense',
    is_default: false,
    is_essential: false,
    is_archived: false,
    ...over,
  }
}

/** Seeded by Moneiro: carries a translated key. */
const seededKeyed = cat({ id: 'sys-1', key: 'groceries', is_default: true })
/** Seeded without a key — the `is_default` half of isSystemCategory(). */
const seededDefault = cat({
  id: 'sys-2',
  name: 'Legacy salary',
  kind: 'income',
  is_default: true,
})
const coffee = cat({ id: 'cus-1', name: 'Coffee' })
const oldGym = cat({ id: 'cus-2', name: 'Old gym', is_archived: true })

const ARCHIVE = 'money:categoryManager.archive'

function sectionFor(headingKey: string): HTMLElement {
  const section = screen
    .getByRole('heading', { name: headingKey })
    .closest('section')
  expect(section).not.toBeNull()
  return section as HTMLElement
}

const yoursSection = () => sectionFor('money:categoryManager.yours')
const systemSection = () => sectionFor('money:categoryManager.system')
const nameField = () => screen.getByLabelText('money:categoryManager.name')
const kindField = () => screen.getByLabelText('money:categoryManager.kind')
const createButton = () => screen.getByTestId('category-create')

function renderPage(categories: CategoryView[]) {
  state.categories = categories
  renderWithProviders(<CategoriesPage />, { initialPath: '/app/money/categories' })
}

beforeEach(() => {
  modeState.mode = 'advanced'
  state.createMutate = vi.fn()
  state.archiveMutate = vi.fn()
  state.restoreMutate = vi.fn()
  state.isLoading = false
})

describe('CategoriesPage — system vs custom', () => {
  it('lists the seeded categories in their own read-only section, with no archive control', () => {
    renderPage([seededKeyed, seededDefault, coffee])

    const system = systemSection()
    // A keyed category shows its translated label; a keyless default its name.
    expect(
      within(system).getByText('money:categories.groceries'),
    ).toBeInTheDocument()
    expect(within(system).getByText('Legacy salary')).toBeInTheDocument()
    expect(within(system).queryByRole('button', { name: ARCHIVE })).toBeNull()
    expect(screen.queryByTestId('category-archive-sys-1')).toBeNull()
    expect(screen.queryByTestId('category-archive-sys-2')).toBeNull()
    expect(screen.getByText('money:categoryManager.systemHint')).toBeInTheDocument()

    // ...and they never leak into the household's own list.
    const yours = yoursSection()
    expect(within(yours).queryByText('money:categories.groceries')).toBeNull()
    expect(within(yours).queryByText('Legacy salary')).toBeNull()
  })

  it('gives every custom category an archive control', () => {
    renderPage([seededKeyed, coffee])

    const yours = yoursSection()
    expect(within(yours).getByText('Coffee')).toBeInTheDocument()
    expect(within(yours).getByRole('button', { name: ARCHIVE })).toBeInTheDocument()
    expect(screen.getByTestId('category-archive-cus-1')).toBeInTheDocument()
    // Nothing is archived, so the toggle stays out of the way.
    expect(
      screen.queryByRole('button', { name: 'money:categoryManager.showArchived' }),
    ).toBeNull()
  })
})

describe('CategoriesPage — creating a category', () => {
  it('trims the name and creates it with the chosen kind', async () => {
    renderPage([seededKeyed, coffee])

    await userEvent.type(nameField(), '   Coffee beans   ')
    await userEvent.selectOptions(kindField(), 'income')
    await userEvent.click(createButton())

    expect(state.createMutate).toHaveBeenCalledTimes(1)
    expect(state.createMutate.mock.calls[0]![0]).toEqual({
      name: 'Coffee beans',
      kind: 'income',
    })
  })

  it('refuses a blank name without touching the mutation', async () => {
    renderPage([seededKeyed, coffee])

    await userEvent.type(nameField(), '    ')
    await userEvent.click(createButton())

    expect(
      screen.getByText('money:categoryManager.nameRequired'),
    ).toBeInTheDocument()
    expect(state.createMutate).not.toHaveBeenCalled()
  })

  it('refuses a name that only differs by case or padding', async () => {
    renderPage([seededKeyed, coffee])

    await userEvent.type(nameField(), '  cOFFEE  ')
    await userEvent.click(createButton())

    expect(screen.getByText('money:categoryManager.duplicate')).toBeInTheDocument()
    expect(state.createMutate).not.toHaveBeenCalled()
  })
})

describe('CategoriesPage — archiving a category', () => {
  it('asks for confirmation before archiving, then archives that category', async () => {
    renderPage([seededKeyed, coffee])

    await userEvent.click(screen.getByTestId('category-archive-cus-1'))

    const dialog = screen.getByRole('dialog')
    expect(
      within(dialog).getByText('money:categoryManager.archiveTitle'),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('money:categoryManager.archiveConfirm'),
    ).toBeInTheDocument()
    // Nothing has been written yet — the dialog is the gate.
    expect(state.archiveMutate).not.toHaveBeenCalled()

    await userEvent.click(within(dialog).getByRole('button', { name: ARCHIVE }))
    expect(state.archiveMutate).toHaveBeenCalledTimes(1)
    expect(state.archiveMutate.mock.calls[0]![0]).toBe('cus-1')
  })

  it('archives nothing when the confirmation is cancelled', async () => {
    renderPage([seededKeyed, coffee])

    await userEvent.click(screen.getByTestId('category-archive-cus-1'))
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'common:cancel',
      }),
    )

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(state.archiveMutate).not.toHaveBeenCalled()
  })

  it('explains a database refusal in the dialog instead of a raw Postgres message', async () => {
    state.archiveMutate = vi.fn(
      (_id: string, options: { onError: (error: unknown) => void }) => {
        options.onError(
          new Error('a system category cannot be renamed or archived'),
        )
      },
    )
    renderPage([seededKeyed, coffee])

    await userEvent.click(screen.getByTestId('category-archive-cus-1'))
    const dialog = screen.getByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: ARCHIVE }))

    expect(
      within(dialog).getByText('money:categoryManager.systemLocked'),
    ).toBeInTheDocument()
    expect(
      within(dialog).queryByText(/a system category cannot be renamed or archived/),
    ).toBeNull()
  })

  it('hides archived categories until "show archived" is pressed', async () => {
    renderPage([seededKeyed, coffee, oldGym])

    expect(screen.queryByText('Old gym')).toBeNull()
    // The parent picker also lists it as an option; the list row is what counts here.
    expect(screen.getAllByText('Coffee').some((el) => el.tagName !== 'OPTION')).toBe(true)

    await userEvent.click(
      screen.getByRole('button', { name: 'money:categoryManager.showArchived' }),
    )

    const yours = yoursSection()
    expect(within(yours).getByText('Old gym')).toBeInTheDocument()
    expect(
      within(yours).getByText('money:categoryManager.archivedBadge'),
    ).toBeInTheDocument()
    // An already-archived row offers no second archive control.
    expect(screen.queryByTestId('category-archive-cus-2')).toBeNull()
    expect(screen.getByTestId('category-restore-cus-2')).toBeInTheDocument()
    expect(screen.getByTestId('category-archive-cus-1')).toBeInTheDocument()

    await userEvent.click(
      screen.getByRole('button', { name: 'money:categoryManager.hideArchived' }),
    )
    expect(screen.queryByText('Old gym')).toBeNull()
  })

  it('restores an archived custom category through the paired lifecycle verb', async () => {
    renderPage([seededKeyed, oldGym])
    await userEvent.click(
      screen.getByRole('button', { name: 'money:categoryManager.showArchived' }),
    )
    await userEvent.click(screen.getByTestId('category-restore-cus-2'))

    expect(state.restoreMutate).toHaveBeenCalledTimes(1)
    expect(state.restoreMutate.mock.calls[0]![0]).toBe('cus-2')
  })
})

describe('CategoriesPage — Gate 35 archive management visibility', () => {
  it('keeps add/use in Simple while the entire archive UI is absent', () => {
    modeState.mode = 'simple'
    renderPage([seededKeyed, coffee, oldGym])

    // Add form and the active list stay fully usable.
    expect(createButton()).toBeInTheDocument()
    // The parent picker also lists it as an option; the list row is what counts here.
    expect(screen.getAllByText('Coffee').some((el) => el.tagName !== 'OPTION')).toBe(true)
    // Archived data is hidden with no management UI: no toggle, no per-item
    // archive control, no restore control. Switching to Advanced reveals it.
    expect(screen.queryByText('Old gym')).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'money:categoryManager.showArchived' }),
    ).toBeNull()
    expect(screen.queryByTestId('category-archive-cus-1')).toBeNull()
    expect(screen.queryByTestId('category-restore-cus-2')).toBeNull()
  })

  it('shows the full archive management UI in Advanced', () => {
    modeState.mode = 'advanced'
    renderPage([seededKeyed, coffee, oldGym])

    expect(
      screen.getByRole('button', { name: 'money:categoryManager.showArchived' }),
    ).toBeInTheDocument()
    expect(screen.getByTestId('category-archive-cus-1')).toBeInTheDocument()
  })
})
