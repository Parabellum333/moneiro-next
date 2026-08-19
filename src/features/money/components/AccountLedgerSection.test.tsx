import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { bounded } from '@/features/reconciliation/queryScope'
import { buildLedgerView } from '../ledgerModel'
import type { LedgerTransaction } from '../ledgerModel'
import { AccountLedgerSection } from './AccountLedgerSection'

/**
 * Premium 1.0 Gate 9b-d-a — the ledger section, rendered.
 *
 * The model is exercised through the REAL `buildLedgerView()` rather than
 * hand-written row objects: a test that fed the view a fabricated
 * `runningBalance` would keep passing after the model stopped withholding it
 * on a truncated read, which is the single most important rule on this page.
 */

const ACCOUNT = 'acc-1'
const OTHER = 'acc-2'

function txn(over: Partial<LedgerTransaction> = {}): LedgerTransaction {
  return {
    id: 'tx-1',
    type: 'expense',
    status: 'cleared',
    source: 'manual',
    account_id: ACCOUNT,
    category_id: null,
    amount: '10.0000',
    currency: 'RON',
    to_account_id: null,
    to_amount: null,
    to_currency: null,
    merchant: null,
    description: 'Fixture row',
    occurred_at: '2026-03-01',
    created_at: '2026-03-01T00:00:00.000Z',
    base_amount: null,
    is_archived: false,
    ...over,
  }
}

function renderSection(
  over: Partial<React.ComponentProps<typeof AccountLedgerSection>> = {},
  rows: LedgerTransaction[] = [txn()],
  limit = 100,
  initialBalance = '100.0000',
  accountId = ACCOUNT,
) {
  const ledger = buildLedgerView({ list: bounded(rows, limit), accountId, initialBalance })
  render(
    <AccountLedgerSection
      accountId={accountId}
      accountCurrency="RON"
      canonicalBalance="90.0000"
      ledger={ledger}
      isLoading={false}
      isError={false}
      language="en"
      accountName={(id) => (id === OTHER ? 'Fixture savings' : null)}
      categoryLabel={() => null}
      {...over}
    />,
  )
  return ledger
}

const section = () => document.querySelector('[data-ledger-section]') as HTMLElement

describe('AccountLedgerSection — the states', () => {
  it('announces loading without pretending there are rows', () => {
    renderSection({ isLoading: true, ledger: null })
    expect(screen.getByRole('status')).toHaveTextContent('Loading the account history')
    expect(document.querySelector('[data-ledger-rows]')).toBeNull()
  })

  it('a failed ledger read is a SECTION failure, and says the rest is fine', () => {
    renderSection({ isError: true, ledger: null })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('The account history could not be loaded.')
    expect(alert).toHaveTextContent('only the history is missing')
  })

  it('an empty history with a zero opening balance says so plainly', () => {
    renderSection({}, [], 100, '0.0000')
    expect(screen.getByText(/No operation has changed this balance yet/)).toBeInTheDocument()
  })

  it('an empty history still shows the opening balance the account started from', () => {
    renderSection({}, [], 100, '2500.0000')
    expect(document.querySelector('[data-ledger-opening-balance]')?.getAttribute('data-ledger-opening-balance')).toBe(
      '2500.0000',
    )
  })
})

describe('AccountLedgerSection — the running balance rule', () => {
  it('shows a balance after each operation when the history is complete', () => {
    renderSection({}, [txn({ id: 'a', amount: '10.0000' })], 100, '100.0000')
    expect(section().getAttribute('data-ledger-running-balance')).toBe('true')
    expect(document.querySelector('[data-ledger-running]')?.getAttribute('data-ledger-running')).toBe(
      '90.0000',
    )
  })

  it('shows NO running balance at all when the history is truncated', () => {
    const rows = [txn({ id: 'a' }), txn({ id: 'b' }), txn({ id: 'c' })]
    renderSection({}, rows, 2, '100.0000')
    expect(section().getAttribute('data-ledger-truncated')).toBe('true')
    expect(section().getAttribute('data-ledger-running-balance')).toBe('false')
    expect(document.querySelector('[data-ledger-running]')).toBeNull()
  })

  it('says WHY the running balance is missing, next to the truncation warning', () => {
    renderSection({}, [txn({ id: 'a' }), txn({ id: 'b' }), txn({ id: 'c' })], 2, '100.0000')
    // A warning Alert, so `role="status"` — not `alert`, which this design
    // reserves for a real failure.
    const notice = section().querySelector('[role="status"]') as HTMLElement
    expect(notice).toHaveTextContent('loaded so far')
    expect(notice).toHaveTextContent('There is older history still to load')
  })

  it('never presents the opening balance as the start of a PARTIAL list', () => {
    renderSection({}, [txn({ id: 'a' }), txn({ id: 'b' })], 1, '100.0000')
    expect(document.querySelector('[data-ledger-opening-balance]')).toBeNull()
  })

  it('a set that exactly fills the cap is complete, and keeps both', () => {
    renderSection({}, [txn({ id: 'a' }), txn({ id: 'b' })], 2, '100.0000')
    expect(section().getAttribute('data-ledger-truncated')).toBe('false')
    expect(document.querySelector('[data-ledger-opening-balance]')).not.toBeNull()
    expect(
      section().querySelector('[data-ledger-completeness="complete"]'),
    ).toHaveTextContent(/complete history of the account/)
  })
})

describe('AccountLedgerSection — the sign is never carried by colour alone', () => {
  it('an increase is written with an explicit + and a word', () => {
    renderSection({}, [txn({ id: 'in', type: 'income', amount: '100.0000' })])
    const row = document.querySelector('[data-ledger-row="in"]') as HTMLElement
    expect(within(row).getByText(/^\+/)).toBeInTheDocument()
    expect(within(row).getByText('increases the balance')).toBeInTheDocument()
  })

  it('a decrease carries its minus and its own word', () => {
    renderSection({}, [txn({ id: 'out', amount: '10.0000' })])
    const row = document.querySelector('[data-ledger-row="out"]') as HTMLElement
    expect(row.getAttribute('data-ledger-direction')).toBe('-1')
    expect(within(row).getByText('decreases the balance')).toBeInTheDocument()
  })

  it('publishes the direction as data, so a capture can audit it', () => {
    renderSection({}, [
      txn({ id: 'in', type: 'income', amount: '5.0000' }),
      txn({ id: 'out', amount: '5.0000', occurred_at: '2026-03-02' }),
    ])
    expect(document.querySelector('[data-ledger-row="in"]')?.getAttribute('data-ledger-direction')).toBe('1')
    expect(document.querySelector('[data-ledger-row="out"]')?.getAttribute('data-ledger-direction')).toBe('-1')
  })
})

describe('AccountLedgerSection — a transfer shows THIS account leg', () => {
  const transfer = txn({
    id: 'tx-transfer',
    type: 'transfer',
    account_id: ACCOUNT,
    to_account_id: OTHER,
    amount: '500.0000',
    currency: 'RON',
    to_amount: '100.0000',
    to_currency: 'EUR',
  })

  it('the source side shows the money leaving, in the source currency', () => {
    renderSection({}, [transfer])
    const row = document.querySelector('[data-ledger-row="tx-transfer"]') as HTMLElement
    expect(row.getAttribute('data-ledger-transfer-leg')).toBe('source')
    const amount = row.querySelector('[data-ledger-effect]')
    expect(amount?.getAttribute('data-ledger-effect')).toBe('-500.0000')
    expect(amount?.getAttribute('data-ledger-currency')).toBe('RON')
  })

  it('the destination side shows the money arriving, in ITS OWN currency', () => {
    renderSection({ accountCurrency: 'EUR' }, [transfer], 100, '0.0000', OTHER)
    const row = document.querySelector('[data-ledger-row="tx-transfer"]') as HTMLElement
    expect(row.getAttribute('data-ledger-transfer-leg')).toBe('destination')
    const amount = row.querySelector('[data-ledger-effect]')
    expect(amount?.getAttribute('data-ledger-effect')).toBe('100.0000')
    expect(amount?.getAttribute('data-ledger-currency')).toBe('EUR')
  })

  it('names the counterparty account when it can be resolved', () => {
    renderSection({}, [transfer])
    expect(screen.getByText(/Transfer out, to Fixture savings/)).toBeInTheDocument()
  })

  it('falls back to a plain label rather than inventing a name', () => {
    renderSection({ accountName: () => null }, [transfer])
    expect(screen.getByText('Transfer out')).toBeInTheDocument()
  })

  it('appears exactly once for the account being viewed', () => {
    renderSection({}, [transfer])
    expect(document.querySelectorAll('[data-ledger-row="tx-transfer"]')).toHaveLength(1)
  })
})

describe('AccountLedgerSection — what it must not do', () => {
  it('never renders a raw ISO date', () => {
    renderSection({}, [txn({ occurred_at: '2026-03-01' })])
    expect(section().textContent).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/)
  })

  it('shows an archived transaction nowhere', () => {
    renderSection({}, [txn({ id: 'gone', is_archived: true }), txn({ id: 'kept' })])
    expect(document.querySelector('[data-ledger-row="gone"]')).toBeNull()
    expect(document.querySelector('[data-ledger-row="kept"]')).not.toBeNull()
  })

  it('offers no Load more once the history is complete', () => {
    renderSection({ hasNextPage: false }, [txn({ id: 'a' }), txn({ id: 'b' })], 2)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('gives the section a real heading, so the page keeps one h1', () => {
    renderSection()
    const heading = screen.getByRole('heading', { level: 2, name: 'Account history' })
    expect(heading).toHaveAttribute('id', 'account-ledger-heading')
    expect(section()).toHaveAttribute('aria-labelledby', 'account-ledger-heading')
  })
})

/**
 * Gate 9b-e-b — the Load more control.
 *
 * The rule the whole page rests on is unchanged: a partial history shows no
 * running balance and no opening balance. What changes is that the user can
 * now DO something about it, and that a failure to load the next page must not
 * destroy what is already on screen.
 */
describe('AccountLedgerSection — Load more', () => {
  const loadMore = () => screen.queryByRole('button')

  it('offers Load more while more history exists', () => {
    renderSection({ hasNextPage: true }, [txn({ id: 'a' }), txn({ id: 'b' })], 2)
    expect(loadMore()).toHaveTextContent('Load more')
  })

  it('calls back exactly once per click', async () => {
    const onLoadMore = vi.fn()
    renderSection({ hasNextPage: true, onLoadMore }, [txn({ id: 'a' })], 1)
    await userEvent.click(loadMore()!)
    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })

  it('stays in the DOM while the next page loads, disabled and busy', () => {
    renderSection({ hasNextPage: true, isFetchingNextPage: true }, [txn({ id: 'a' })], 1)
    const button = loadMore()!
    expect(button).toBeInTheDocument()
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).toHaveTextContent('Loading more')
  })

  it('a next-page failure keeps the rows and offers Retry', () => {
    renderSection(
      { hasNextPage: false, isNextPageError: true },
      [txn({ id: 'a' }), txn({ id: 'b' })],
      2,
    )
    // The rows already loaded are still there…
    expect(document.querySelectorAll('[data-ledger-row]')).toHaveLength(2)
    // …the failure is stated…
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded')
    // …and the control becomes a retry.
    expect(loadMore()).toHaveTextContent('Try again')
    expect(section().getAttribute('data-ledger-next-state')).toBe('error')
  })

  it('the Retry control meets the touch target', () => {
    renderSection({ hasNextPage: true }, [txn({ id: 'a' })], 1)
    expect(loadMore()!.className).toContain('min-h-11')
  })

  it('announces the loaded count politely, without moving focus', () => {
    // Three rows for a cap of two: the model really is partial here, which is
    // what makes the "loaded so far" wording the correct one.
    renderSection({ hasNextPage: true }, [txn({ id: 'a' }), txn({ id: 'b' }), txn({ id: 'c' })], 2)
    const live = [...section().querySelectorAll('[aria-live="polite"]')]
    expect(live.length).toBeGreaterThan(0)
    expect(live[0]).toHaveTextContent(/loaded/)
  })

  it('withholds the running balance and the opening balance while more remains', () => {
    renderSection({ hasNextPage: true }, [txn({ id: 'a' }), txn({ id: 'b' }), txn({ id: 'c' })], 2)
    // `isTruncated` is what the model was given; the section must not show a
    // balance the model refused to compute.
    expect(document.querySelector('[data-ledger-running]')).toBeNull()
    expect(document.querySelector('[data-ledger-opening-balance]')).toBeNull()
  })

  it('publishes the pagination state as data for the capture audit', () => {
    renderSection({ hasNextPage: true, pageCount: 2 }, [txn({ id: 'a' })], 1)
    expect(section().getAttribute('data-ledger-has-next-page')).toBe('true')
    expect(section().getAttribute('data-ledger-page-count')).toBe('2')
    expect(section().getAttribute('data-ledger-next-state')).toBe('idle')
  })

  it('reports the end of the history when nothing remains', () => {
    renderSection({ hasNextPage: false, pageCount: 3 }, [txn({ id: 'a' })], 1)
    expect(section().getAttribute('data-ledger-next-state')).toBe('end')
    expect(loadMore()).toBeNull()
  })
})
