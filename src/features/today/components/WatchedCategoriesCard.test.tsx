import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import { readWatchlist, writeWatchlist } from '@/features/reports/useCategoryWatchlist'
import { WatchedCategoriesCard } from './WatchedCategoriesCard'

/** Track C, CI-A5 — the Today card for categories starred in Reports. */

const labels: Record<string, string> = { food: 'Mâncare', fun: 'Distracție', gifts: 'Cadouri' }

function renderCard() {
  return renderWithProviders(
    <WatchedCategoriesCard
      watchedIds={['food', 'fun', 'gifts']}
      rows={[
        { categoryId: 'food', currency: 'MDL', spent: '1200.0000', previousSameDays: '1000.0000', delta: '200.0000', planned: '3000.0000' },
        { categoryId: 'fun', currency: 'MDL', spent: '0.0000', previousSameDays: '150.0000', delta: '-150.0000', planned: null },
      ]}
      labelFor={(id) => labels[id] ?? ''}
      language="en"
      isLoading={false}
      isError={false}
      onRetry={vi.fn()}
    />,
  )
}

describe('WatchedCategoriesCard', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('compares each watched category with last month by the same day', () => {
    renderCard()
    expect(screen.getByRole('heading', { level: 2, name: 'Watched categories' })).toBeInTheDocument()
    expect(screen.getByText('Mâncare')).toBeInTheDocument()
    expect(screen.getByText(/MDL\s?200\.00 more than last month by the same day/)).toBeInTheDocument()
    expect(screen.getByText(/Monthly budget: MDL\s?3,000\.00/)).toBeInTheDocument()
    expect(screen.getByText(/MDL\s?150\.00 less than last month by the same day/)).toBeInTheDocument()
  })

  it('still lists a watched category with no recent spending', () => {
    renderCard()
    expect(screen.getByText('Cadouri')).toBeInTheDocument()
    expect(screen.getByText('No spending in the last two months')).toBeInTheDocument()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderCard()
    await expectNoA11yViolations(container, 'today:watched')
  })
})

describe('category watchlist storage', () => {
  it('round-trips a household list and ignores bad data', () => {
    const data = new Map<string, string>()
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
    writeWatchlist('h1', new Set(['food', 'fun']), storage)
    expect([...readWatchlist('h1', storage)].sort()).toEqual(['food', 'fun'])
    data.set('moneiro.category-watch.v1.h2', 'nope')
    expect(readWatchlist('h2', storage).size).toBe(0)
    expect(readWatchlist(null, storage).size).toBe(0)
  })
})
