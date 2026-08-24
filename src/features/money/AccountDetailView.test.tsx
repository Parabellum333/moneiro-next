import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import type { AccountView } from '@/features/finance/model'
import { draftFromAccount } from '@/features/finance/components/accountDraft'
import { AccountDetailView } from './AccountDetailPage'

/**
 * Premium 1.0 Gate 9a.1, Finding B — the pure view behind
 * `/app/money/:accountId`. It is the exact markup the real route renders
 * (`AccountDetailPage` returns this and nothing else), which is what lets the
 * dev preview photograph the real page instead of a lookalike.
 */

vi.mock('@/features/finance/components/AccountEditModal', () => ({
  AccountEditModal: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="account edit" /> : null,
}))

const ACCOUNT: AccountView = {
  id: 'acc-1',
  name: 'Everyday',
  type: 'checking',
  currency: 'RON',
  initial_balance: '0',
  institution: 'Fixture Bank',
  include_in_net_worth: true,
  is_liability: false,
  available_for_spending: true,
  is_archived: false,
  balance: '8420.5000',
  overdraft_limit: '500.0000',
}
const CARD: AccountView = {
  ...ACCOUNT,
  id: 'acc-card',
  name: 'Credit card',
  type: 'card',
  is_liability: true,
  balance: '-1250.0000',
  available_for_spending: false,
  overdraft_limit: null,
}

function render(over: Partial<Parameters<typeof AccountDetailView>[0]> = {}) {
  const onEdit = vi.fn()
  const onArchive = vi.fn()
  const onRestore = vi.fn()
  const onNavigate = vi.fn()
  const account = (
    over.account === undefined ? ACCOUNT : over.account
  ) as AccountView | null
  const utils = renderWithProviders(
    <AccountDetailView
      account={account}
      debt={null}
      savings={null}
      draft={account ? draftFromAccount(account, null, null) : null}
      language="en"
      isLoading={false}
      editOpen={false}
      onEdit={onEdit}
      onCloseEdit={vi.fn()}
      onArchive={onArchive}
      onRestore={onRestore}
      onNavigate={onNavigate}
      {...over}
    />,
  )
  return { ...utils, onEdit, onArchive, onRestore, onNavigate }
}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

describe('AccountDetailView — the real detail surface', () => {
  it('shows the account name, type, institution, balance and currency', () => {
    render()
    expect(
      screen.getByRole('heading', { level: 1, name: 'Everyday' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Fixture Bank/)).toBeInTheDocument()
    expect(screen.getByText('RON 8,420.50')).toBeInTheDocument()
    expect(
      screen.getByText(i18n.t('money:detail.currentBalance')),
    ).toBeInTheDocument()
  })

  it('shows a liability as the amount owed, with its own label', () => {
    render({ account: CARD, draft: draftFromAccount(CARD, null, null) })
    // The hero figure, next to its own "owed" label (the card terms section
    // below repeats the figure with its own framing).
    const label = screen.getByText(i18n.t('debts:debt.owed'))
    // `Intl` separates the currency code with a non-breaking space, so raw
    // textContent has to be normalised before comparing.
    const hero = (label.parentElement?.textContent ?? '').replace(/\s/g, ' ')
    expect(hero).toContain('RON 1,250.00')
    expect(hero).not.toContain('-RON')
  })

  it('surfaces the account flags as badges, not as colour alone', () => {
    render()
    expect(
      screen.getByText(i18n.t('money:account.includeInNetWorth')),
    ).toBeInTheDocument()
    expect(
      screen.getByText(i18n.t('money:account.availableForSpending')),
    ).toBeInTheDocument()
    expect(screen.getByText(/RON 500\.00/)).toBeInTheDocument()
  })

  it('offers a real back link to the accounts tab', () => {
    render()
    expect(
      screen.getByRole('link', { name: i18n.t('money:detail.back') }),
    ).toHaveAttribute('href', '/app/money?tab=accounts')
  })

  it('keeps edit and archive as separate, individually named actions', async () => {
    const user = userEvent.setup()
    const { onEdit, onArchive } = render()

    await user.click(screen.getByRole('button', { name: i18n.t('common:edit') }))
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onArchive).not.toHaveBeenCalled()

    await user.click(
      screen.getByRole('button', { name: i18n.t('money:account.archive') }),
    )
    expect(onArchive).toHaveBeenCalledTimes(1)
  })

  it('makes an archived account read-only and offers the paired restore action', async () => {
    const user = userEvent.setup()
    const archived = { ...ACCOUNT, is_archived: true }
    const { onEdit, onArchive, onRestore } = render({
      account: archived,
      draft: draftFromAccount(archived, null, null),
    })
    expect(screen.getByText(i18n.t('money:account.archived'))).toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: i18n.t('money:account.restore') }),
    )
    expect(onRestore).toHaveBeenCalledTimes(1)
    expect(onEdit).not.toHaveBeenCalled()
    expect(onArchive).not.toHaveBeenCalled()
    expect(
      screen.queryByRole('button', { name: i18n.t('common:edit') }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: i18n.t('money:account.archive') }),
    ).not.toBeInTheDocument()
  })

  it('surfaces lifecycle failures without exposing a raw database message', () => {
    render({ lifecycleError: 'common:saveError' })
    expect(screen.getByText(i18n.t('common:saveError'))).toBeInTheDocument()
  })

  it('routes the statement and reconcile actions to their existing destinations', async () => {
    const user = userEvent.setup()
    const { onNavigate } = render()
    await user.click(
      screen.getByRole('button', {
        name: i18n.t('reconciliation:actions.reconcile'),
      }),
    )
    expect(onNavigate).toHaveBeenCalledWith('/app/money/acc-1/reconcile')
  })

  it('renders the loading, not-found and error branches distinctly', () => {
    const loading = render({ isLoading: true, account: null, draft: null })
    expect(document.querySelector('[data-money-state="loading"]')).not.toBeNull()
    loading.unmount()

    const missing = render({ account: null, draft: null })
    expect(screen.getByText(i18n.t('money:detail.notFound'))).toBeInTheDocument()
    expect(document.querySelector('[data-money-state="not-found"]')).not.toBeNull()
    missing.unmount()

    render({ account: null, draft: null, isError: true })
    expect(document.querySelector('[data-money-state="error"]')).not.toBeNull()
    expect(
      screen.queryByText(i18n.t('money:detail.notFound')),
    ).not.toBeInTheDocument()
  })

  it('is neither a tab list nor the accounts master list — it is its own page', () => {
    render()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('list', { name: i18n.t('money:money.accountsListLabel') }),
    ).not.toBeInTheDocument()
  })

  it('keeps a gapless heading outline under a single h1', () => {
    render()
    const levels = Array.from(document.querySelectorAll('h1, h2, h3')).map((h) =>
      Number(h.tagName[1]),
    )
    expect(levels.filter((l) => l === 1)).toHaveLength(1)
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1)
    }
  })
})

describe('AccountDetailView — parity with the real route', () => {
  const source = readFileSync('src/features/money/AccountDetailPage.tsx', 'utf8')

  it('is what AccountDetailPage renders, so the preview cannot drift from production', () => {
    expect(source).toContain('<AccountDetailView')
    expect(source).toContain('export function AccountDetailView')
  })

  it('owns no data fetching or routing of its own — those stay in the container', () => {
    const viewBody = source.slice(
      source.indexOf('export function AccountDetailView'),
    )
    for (const banned of [
      'useAccounts(',
      'useDebts(',
      'useSavings(',
      'useNavigate(',
      'useParams(',
    ]) {
      expect(viewBody, `${banned} must stay in the container`).not.toContain(banned)
    }
  })
})
