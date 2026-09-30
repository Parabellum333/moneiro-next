import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import type { CategoryView } from '@/features/finance/model'
import type { CategorizationRule } from '@/features/finance/categorizationRules'
import { CategorizationRulesView } from './CategorizationRulesSection'
import type { CategorizationRulesViewProps } from './CategorizationRulesSection'

/** Track C, CI-C1 — managing categorization rules on the Categories page. */

const categories: CategoryView[] = [
  { id: 'c1', key: null, name: 'Cafea', kind: 'expense', is_default: false, is_essential: false, is_archived: false },
  { id: 'c2', key: null, name: 'Vechi', kind: 'expense', is_default: false, is_essential: false, is_archived: true },
]

const rules: CategorizationRule[] = [
  { id: 'r1', pattern: 'Starbucks', match_field: 'merchant', category_id: 'c1', priority: 100, enabled: true, created_at: '2026-10-01T00:00:00Z' },
]

function renderView(over: Partial<CategorizationRulesViewProps> = {}) {
  const props: CategorizationRulesViewProps = {
    rules,
    categories,
    canWrite: true,
    isLoading: false,
    isError: false,
    isSaving: false,
    saveError: false,
    onRetry: vi.fn(),
    onCreate: vi.fn(),
    onToggle: vi.fn(),
    onDelete: vi.fn(),
    ...over,
  }
  return { ...renderWithProviders(<CategorizationRulesView {...props} />), props }
}

describe('CategorizationRulesView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('describes each rule in words', () => {
    renderView()
    expect(screen.getByText('“Starbucks” in merchant → Cafea')).toBeInTheDocument()
  })

  it('creates a rule and refuses an incomplete one', () => {
    const { props } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }))
    expect(props.onCreate).not.toHaveBeenCalled()
    expect(screen.getByText('Enter the text to look for and choose a category.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Text to look for'), { target: { value: '  Linella ' } })
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'c1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }))
    expect(props.onCreate).toHaveBeenCalledWith({ pattern: 'Linella', matchField: 'any', categoryId: 'c1' })
  })

  it('never offers an archived category for a new rule', () => {
    renderView()
    const options = Array.from((screen.getByLabelText('Category') as HTMLSelectElement).options).map((o) => o.value)
    expect(options).not.toContain('c2')
  })

  it('toggles and deletes a rule', () => {
    const { props } = renderView()
    fireEvent.click(screen.getByLabelText('Rule “Starbucks” is active'))
    expect(props.onToggle).toHaveBeenCalledWith(rules[0], false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete rule “Starbucks”' }))
    expect(props.onDelete).toHaveBeenCalledWith(rules[0])
  })

  it('shows rules read-only to a viewer', () => {
    renderView({ canWrite: false })
    expect(screen.queryByRole('button', { name: 'Add rule' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete rule/ })).toBeNull()
    expect(screen.getByText('“Starbucks” in merchant → Cafea')).toBeInTheDocument()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderView()
    await expectNoA11yViolations(container, 'money:categorization-rules')
  })
})
