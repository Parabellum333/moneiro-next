import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import type { AccountView } from '@/features/finance/model'
import { setMatchingMediaQueries } from '@/test/matchMedia'
import { MONEY_MASTER_DETAIL_QUERY } from '../moneyContract'
import { AccountsTab } from './AccountsTab'

/**
 * Premium 1.0 Gate 9a — Money → Accounts: the list, the desktop selection,
 * the real link through to the unchanged detail route, and the per-currency
 * totals that are never combined.
 */

vi.mock('@/features/finance/components/AccountWizard', () => ({
  AccountWizard: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="account wizard" /> : null,
}))

const account = (
  over: Partial<AccountView> & Pick<AccountView, 'id' | 'name' | 'currency' | 'balance'>,
): AccountView => ({
  type: 'checking',
  initial_balance: '0',
  institution: null,
  include_in_net_worth: true,
  is_liability: false,
  available_for_spending: false,
  is_archived: false,
  overdraft_limit: null,
  ...over,
})

const ACCOUNTS: AccountView[] = [
  account({ id: 'acc-1', name: 'Everyday', currency: 'RON', balance: '1500.0000', available_for_spending: true }),
  account({ id: 'acc-2', name: 'Euro pot', currency: 'EUR', balance: '800.0000', type: 'savings' }),
  account({ id: 'acc-3', name: 'Credit card', currency: 'RON', balance: '-250.0000', type: 'card', is_liability: true }),
]

function render(over: Partial<Parameters<typeof AccountsTab>[0]> = {}) {
  const onSelect = vi.fn()
  const utils = renderWithProviders(
    <AccountsTab
      accounts={ACCOUNTS}
      language="en"
      isLoading={false}
      isError={false}
      selectedId={null}
      onSelect={onSelect}
      defaultCurrency="RON"
      {...over}
    />,
  )
  return { ...utils, onSelect }
}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

/**
 * Gate 9a.1 — the row's SHAPE depends on the breakpoint, so each suite states
 * which side of it it is testing rather than inheriting jsdom's "nothing
 * matches" default.
 */
let restoreMedia = () => {}
const atMasterDetail = () => {
  restoreMedia()
  restoreMedia = setMatchingMediaQueries([MONEY_MASTER_DETAIL_QUERY])
}
const belowMasterDetail = () => {
  restoreMedia()
  restoreMedia = setMatchingMediaQueries([])
}

afterEach(() => {
  restoreMedia()
  restoreMedia = () => {}
})

describe('AccountsTab — list', () => {
  it('offers a real retry when accounts cannot be loaded', async () => {
    const onRetry = vi.fn()
    render({ accounts: [], isError: true, onRetry })
    await userEvent.click(screen.getByRole('button', { name: i18n.t('common:retry') }))
    expect(onRetry).toHaveBeenCalledOnce()
    expect(screen.queryByText(i18n.t('money:account.emptyTitle'))).not.toBeInTheDocument()
  })

  it('lists every active account with its type and its own currency', () => {
    render()
    const list = screen.getByRole('list', { name: i18n.t('money:money.accountsListLabel') })
    expect(within(list).getByText('Everyday')).toBeInTheDocument()
    expect(within(list).getByText('Euro pot')).toBeInTheDocument()
    expect(within(list).getByText('RON 1,500.00')).toBeInTheDocument()
    expect(within(list).getByText('€800.00')).toBeInTheDocument()
  })

  it('shows a liability as the amount owed, not as a negative number', () => {
    render()
    const list = screen.getByRole('list', { name: i18n.t('money:money.accountsListLabel') })
    expect(within(list).getByText('RON 250.00')).toBeInTheDocument()
    expect(within(list).queryByText('-RON 250.00')).not.toBeInTheDocument()
  })

  it('gives the list a real accessible name', () => {
    render()
    expect(
      screen.getByRole('list', { name: i18n.t('money:money.accountsListLabel') }),
    ).toBeInTheDocument()
  })

  it('hides archived accounts until they are explicitly requested', async () => {
    const user = userEvent.setup()
    const archived = [...ACCOUNTS, account({ id: 'acc-4', name: 'Old card', currency: 'RON', balance: '0.0000', is_archived: true })]
    render({ accounts: archived })

    expect(screen.queryByText('Old card')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('money-toggle-archived'))
    expect(screen.getByText('Old card')).toBeInTheDocument()
    expect(screen.getByText(i18n.t('money:account.archived'))).toBeInTheDocument()
  })

  it('never offers a restore action for an archived account', async () => {
    const user = userEvent.setup()
    render({ accounts: [...ACCOUNTS, account({ id: 'acc-4', name: 'Old card', currency: 'RON', balance: '0.0000', is_archived: true })] })
    await user.click(screen.getByTestId('money-toggle-archived'))
    expect(screen.queryByRole('button', { name: /restore|restaur/i })).not.toBeInTheDocument()
  })
})

describe('AccountsTab — per-currency totals', () => {
  it('shows one total per currency and never a combined figure', () => {
    render()
    const totals = screen.getByText(i18n.t('money:money.accountsTotalsTitle')).parentElement!
    // RON: 1500 − 250 (the card's signed balance) = 1250. EUR stays alone.
    expect(within(totals).getByText('RON 1,250.00')).toBeInTheDocument()
    expect(within(totals).getByText('€800.00')).toBeInTheDocument()
    expect(within(totals).queryByText(/2,050|2050/)).not.toBeInTheDocument()
  })

  it('states the per-currency policy in words', () => {
    render()
    expect(screen.getByText(i18n.t('money:today.balancesPerCurrencyNote'))).toBeInTheDocument()
  })
})

describe('AccountsTab — desktop selection (master-detail)', () => {
  beforeEach(atMasterDetail)

  it('reports the chosen account id to the container, which owns the URL', async () => {
    const user = userEvent.setup()
    const { onSelect } = render()
    await user.click(screen.getByTestId('account-row-acc-2'))
    expect(onSelect).toHaveBeenCalledWith('acc-2')
  })

  it('marks the selected row with more than colour: a badge and aria-current', () => {
    render({ selectedId: 'acc-2' })
    const row = screen.getByTestId('account-row-acc-2')
    expect(row).toHaveAttribute('aria-current', 'true')
    expect(within(row).getByText(i18n.t('money:money.accountSelected'))).toBeInTheDocument()
    expect(screen.getByTestId('account-row-acc-1')).not.toHaveAttribute('aria-current')
  })

  it('renders the selected account summary in the side panel', () => {
    render({ selectedId: 'acc-2' })
    const preview = screen.getByTestId('account-preview')
    expect(within(preview).getByText('Euro pot')).toBeInTheDocument()
    expect(within(preview).getByText('€800.00')).toBeInTheDocument()
  })

  it('invites a selection instead of guessing one when nothing is selected', () => {
    render({ selectedId: null })
    expect(screen.getByTestId('account-preview-empty')).toBeInTheDocument()
  })

  it('falls back to the empty panel for an account id that does not exist (stale deep link)', () => {
    render({ selectedId: 'acc-missing' })
    expect(screen.getByTestId('account-preview-empty')).toBeInTheDocument()
  })

  it('always offers a real link through to the unchanged detail route', () => {
    render({ selectedId: 'acc-2' })
    expect(screen.getByTestId('account-open-acc-2')).toHaveAttribute('href', '/app/money/acc-2')
    expect(
      within(screen.getByTestId('account-preview')).getByRole('link', {
        name: i18n.t('money:money.accountOpenFull'),
      }),
    ).toHaveAttribute('href', '/app/money/acc-2')
  })

  it('keeps every row reachable by keyboard, select and open being separate controls', async () => {
    const user = userEvent.setup()
    const { onSelect } = render()
    // Focus the first row directly, then prove the tab order continues
    // through its own "open full details" link and on to the next row.
    screen.getByTestId('account-row-acc-1').focus()
    expect(screen.getByTestId('account-row-acc-1')).toHaveFocus()

    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledWith('acc-1')

    await user.tab()
    expect(screen.getByTestId('account-open-acc-1')).toHaveFocus()
    await user.tab()
    expect(screen.getByTestId('account-row-acc-2')).toHaveFocus()
  })
})

describe('AccountsTab — states', () => {
  it('offers the first-account CTA when there is none', () => {
    render({ accounts: [] })
    expect(screen.getByText(i18n.t('money:account.emptyTitle'))).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: i18n.t('money:account.addFirst') }),
    ).toBeInTheDocument()
  })

  it('reports an error distinctly from having no accounts', () => {
    render({ isError: true, accounts: [] })
    expect(screen.getByText(i18n.t('money:money.sectionErrorTitle'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:account.emptyTitle'))).not.toBeInTheDocument()
  })

  it('shows placeholders while loading, never an empty state', () => {
    render({ isLoading: true, accounts: [] })
    expect(screen.queryByText(i18n.t('money:account.emptyTitle'))).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('money:money.sectionErrorTitle'))).not.toBeInTheDocument()
  })

  it('opens the existing account wizard for a new account', async () => {
    const user = userEvent.setup()
    render()
    await user.click(screen.getByTestId('money-add-account'))
    expect(await screen.findByRole('dialog', { name: 'account wizard' })).toBeInTheDocument()
  })
})

/**
 * Premium 1.0 Gate 9a.1, Finding A — below the master-detail breakpoint there
 * is no panel, so there must be no selection either: the row is one link to
 * the real detail route and nothing else. V1 let a narrow viewport set
 * `?account=` and show "Selected" while nothing appeared on screen.
 */
describe('AccountsTab — linear flow below the master-detail breakpoint', () => {
  beforeEach(belowMasterDetail)

  it('renders each row as a single link straight to the real detail route', () => {
    render()
    const row = screen.getByTestId('account-row-acc-2')
    expect(row.tagName.toLowerCase()).toBe('a')
    expect(row).toHaveAttribute('href', '/app/money/acc-2')
  })

  it('offers exactly ONE control per account — no second, indistinct action', () => {
    render()
    expect(screen.queryByTestId('account-open-acc-2')).not.toBeInTheDocument()
    const list = screen.getByRole('list', { name: i18n.t('money:money.accountsListLabel') })
    // One interactive element per account row.
    const rowItems = within(list).getAllByRole('listitem')
    for (const item of rowItems) {
      expect(within(item).getAllByRole('link')).toHaveLength(1)
      expect(within(item).queryAllByRole('button')).toHaveLength(0)
    }
  })

  it('never shows a selected state that leads nowhere', () => {
    render({ selectedId: 'acc-2' })
    expect(screen.getByTestId('account-row-acc-2')).not.toHaveAttribute('aria-current')
    expect(screen.queryByText(i18n.t('money:money.accountSelected'))).not.toBeInTheDocument()
  })

  it('renders no side panel at all', () => {
    render({ selectedId: 'acc-2' })
    expect(screen.queryByTestId('account-preview')).not.toBeInTheDocument()
    expect(screen.queryByTestId('account-preview-empty')).not.toBeInTheDocument()
  })

  it('never calls onSelect — activating a row navigates instead', async () => {
    const user = userEvent.setup()
    const { onSelect } = render()
    await user.click(screen.getByTestId('account-row-acc-1'))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('nests no interactive element inside another', () => {
    render()
    const row = screen.getByTestId('account-row-acc-1')
    expect(row.querySelector('a, button, input, select')).toBeNull()
  })

  it('names the destination for a screen reader, including the account', () => {
    render()
    expect(
      screen.getByRole('link', { name: i18n.t('money:money.accountOpen', { name: 'Euro pot' }) }),
    ).toHaveAttribute('href', '/app/money/acc-2')
  })

  it('activates the destination from the keyboard', async () => {
    const user = userEvent.setup()
    render()
    screen.getByTestId('account-row-acc-1').focus()
    expect(screen.getByTestId('account-row-acc-1')).toHaveFocus()
    await user.tab()
    // The next stop is the NEXT account, not a second control for this one.
    expect(screen.getByTestId('account-row-acc-2')).toHaveFocus()
  })
})

/**
 * Gate 9a.1, Finding D — the mobile Add action is the bottom bar's centre
 * button (the desktop FAB does not render below `lg`), so a page-level Add
 * button would be a second mechanism for the same thing.
 */
describe('AccountsTab — a single Add mechanism per breakpoint', () => {
  it('keeps the page-level Add button out of the mobile layout', () => {
    belowMasterDetail()
    render()
    const addButton = screen.getByTestId('money-add-account')
    // Rendered but display:none below `lg` — never two visible Add controls.
    expect(addButton.closest('[class*="hidden"]')).not.toBeNull()
    expect(addButton.closest('[class*="lg:block"]')).not.toBeNull()
  })

  it('keeps the empty-state onboarding CTA visible at every width', () => {
    belowMasterDetail()
    render({ accounts: [] })
    const cta = screen.getByRole('button', { name: i18n.t('money:account.addFirst') })
    expect(cta.closest('[class*="hidden"]')).toBeNull()
  })
})
