import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { CreateFromLineModal } from './CreateFromLineModal'
import type { AccountView } from '@/features/finance/model'
import type { BankStatementLineRow } from '@/lib/supabase/database.types'

/**
 * F2: a transfer created from a statement line stays same-currency (the RPC
 * rejects cross-currency), so the destination picker must offer only active,
 * same-currency accounts other than the statement account — and when none
 * exists, a real "add account" CTA instead of a dead dropdown.
 */

vi.mock('../useReconciliation', () => ({
  useCreateTransactionFromLine: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/features/finance/components/AccountWizard', () => ({
  AccountWizard: ({ open }: { open: boolean }) => (open ? <div>account-wizard-open</div> : null),
}))

const line = {
  id: 'line1',
  account_id: 'accRON',
  currency: 'RON',
  balance_delta: '200.00',
  booking_date: '2026-07-23',
  description: 'Incoming transfer',
  merchant: null,
} as unknown as BankStatementLineRow

const sourceAccount = { id: 'accRON', name: 'Main RON', currency: 'RON', is_archived: false } as AccountView

function accounts(list: Partial<AccountView>[]): AccountView[] {
  return list as AccountView[]
}

const noop = () => {}

describe('CreateFromLineModal — cross-currency transfer (F2)', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en')
  })

  it('offers only active, same-currency accounts (excluding the statement account) as destinations', async () => {
    render(
      <CreateFromLineModal
        open
        onClose={noop}
        line={line}
        account={sourceAccount}
        accounts={accounts([
          { id: 'accRON', name: 'Main RON', currency: 'RON', is_archived: false }, // the statement account
          { id: 'accRON2', name: 'Savings RON', currency: 'RON', is_archived: false }, // valid
          { id: 'accEUR', name: 'Euro', currency: 'EUR', is_archived: false }, // wrong currency
          { id: 'accArch', name: 'Old RON', currency: 'RON', is_archived: true }, // archived
        ])}
        categories={[]}
      />,
    )

    await userEvent.selectOptions(screen.getByLabelText('Type'), 'transfer')
    const dest = screen.getByLabelText('The other account')

    expect(within(dest).getByRole('option', { name: 'Savings RON · RON' })).toBeInTheDocument()
    expect(within(dest).queryByRole('option', { name: 'Euro · EUR' })).not.toBeInTheDocument()
    expect(within(dest).queryByRole('option', { name: 'Main RON · RON' })).not.toBeInTheDocument()
    expect(within(dest).queryByRole('option', { name: 'Old RON · RON' })).not.toBeInTheDocument()
  })

  it('shows an explanation and a real add-account CTA when no same-currency account exists', async () => {
    render(
      <CreateFromLineModal
        open
        onClose={noop}
        line={line}
        account={sourceAccount}
        accounts={accounts([
          { id: 'accRON', name: 'Main RON', currency: 'RON', is_archived: false }, // statement account only
          { id: 'accEUR', name: 'Euro', currency: 'EUR', is_archived: false }, // wrong currency
        ])}
        categories={[]}
      />,
    )

    await userEvent.selectOptions(screen.getByLabelText('Type'), 'transfer')

    // No destination dropdown; an explanation and a real CTA instead.
    expect(screen.queryByLabelText('The other account')).not.toBeInTheDocument()
    expect(screen.getByText(/No other RON account is available/i)).toBeInTheDocument()
    const cta = screen.getByRole('button', { name: 'Add an account' })
    expect(cta).toBeInTheDocument()

    // The confirm button is disabled (cannot create a transfer with no destination).
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()

    // The CTA actually opens the account-creation flow.
    await userEvent.click(cta)
    expect(screen.getByText('account-wizard-open')).toBeInTheDocument()
  })
})
