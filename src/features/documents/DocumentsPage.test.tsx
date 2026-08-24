import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const state = vi.hoisted(() => {
  const query = <T,>(data: T) => ({
    data,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  })
  return {
    profile: query({ base_currency: 'RON', locale: 'en' }),
    household: query('hh-1'),
    accounts: query([
      {
        id: 'a1',
        name: 'Card',
        type: 'checking',
        currency: 'RON',
        balance: '100',
        is_archived: false,
      },
    ]),
    categories: query([]),
    role: query<string | null>('owner'),
  }
})

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => state.profile,
}))
vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => state.household,
  useAccounts: () => state.accounts,
  useCategories: () => state.categories,
  useHouseholdRole: () => state.role,
}))
vi.mock('@/features/receipts/txn/ReceiptsListPage', () => ({
  ReceiptsListPage: (props: Record<string, unknown>) => (
    <div
      data-testid="receipts-list"
      data-heading={String(props.headingLevel)}
      data-embedded={String(props.embedded)}
    />
  ),
}))
vi.mock('@/features/receipts/txn/ReceiptFlow', () => ({
  ReceiptFlow: ({ householdId }: { householdId: string }) => (
    <div data-testid="receipt-flow">{householdId}</div>
  ),
}))

import { DocumentsPage } from './DocumentsPage'

const renderPage = () =>
  render(
    <MemoryRouter>
      <DocumentsPage />
    </MemoryRouter>,
  )

describe('DocumentsPage — Gate 26 IA and scan access', () => {
  beforeEach(() => {
    state.profile.data = { base_currency: 'RON', locale: 'en' }
    state.household.data = 'hh-1'
    state.accounts.data = [
      {
        id: 'a1',
        name: 'Card',
        type: 'checking',
        currency: 'RON',
        balance: '100',
        is_archived: false,
      },
    ]
    state.categories.data = []
    state.role.data = 'owner'
    for (const query of [
      state.profile,
      state.household,
      state.accounts,
      state.categories,
      state.role,
    ]) {
      query.isLoading = false
      query.isError = false
      query.refetch.mockReset()
    }
  })

  it('is always a real Documents page with an embedded receipts section', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'documents:title' })).toBeVisible()
    expect(screen.getByText('documents:privacyBody')).toBeVisible()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByTestId('receipts-list')).toHaveAttribute('data-heading', '2')
    expect(screen.getByTestId('receipts-list')).toHaveAttribute('data-embedded', 'true')
  })

  it('opens the shared capture/review flow for a writable household member', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'documents:scanAction' }))
    expect(await screen.findByTestId('receipt-flow')).toHaveTextContent('hh-1')
  })

  it('keeps a viewer read-only and does not expose the scan action', () => {
    state.role.data = 'viewer'
    renderPage()
    expect(screen.queryByRole('button', { name: 'documents:scanAction' })).not.toBeInTheDocument()
    expect(screen.getByText('documents:readOnly')).toBeVisible()
  })

  it('explains the account prerequisite without hiding saved receipts', () => {
    state.accounts.data = []
    renderPage()
    expect(screen.getByText('documents:needAccountBody')).toBeVisible()
    expect(screen.getByRole('link', { name: 'documents:openMoney' })).toHaveAttribute(
      'href',
      '/app/money',
    )
    expect(screen.getByTestId('receipts-list')).toBeVisible()
  })

  it('shows a retryable role/context error while preserving the receipt list', async () => {
    state.role.data = null
    state.role.isError = true
    renderPage()
    expect(screen.getByText('documents:contextErrorBody')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'common:retry' }))
    expect(state.role.refetch).toHaveBeenCalledOnce()
    expect(state.accounts.refetch).toHaveBeenCalledOnce()
    expect(screen.getByTestId('receipts-list')).toBeVisible()
  })
})
