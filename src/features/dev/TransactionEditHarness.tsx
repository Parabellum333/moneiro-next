import { TransactionList } from '@/features/finance/components/TransactionList'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'

/**
 * DEV / e2e ONLY harness (never in production builds) for the 5B.1 edit and
 * archive controls. It renders the real TransactionList against in-memory rows,
 * so the row actions, the edit forms and the archive confirmation can be driven
 * without auth or a database — exactly like the other dev harnesses.
 */
const ACCOUNTS: AccountView[] = [
  { id: 'acc-ron', name: 'Cont curent', type: 'checking', currency: 'RON', balance: '1000.0000', initial_balance: '0.0000', institution: null, include_in_net_worth: true, is_liability: false, available_for_spending: true, is_archived: false, overdraft_limit: null },
  { id: 'acc-ron-2', name: 'Numerar', type: 'cash', currency: 'RON', balance: '250.0000', initial_balance: '0.0000', institution: null, include_in_net_worth: true, is_liability: false, available_for_spending: true, is_archived: false, overdraft_limit: null },
  { id: 'acc-eur', name: 'Cont EUR', type: 'savings', currency: 'EUR', balance: '500.0000', initial_balance: '0.0000', institution: null, include_in_net_worth: true, is_liability: false, available_for_spending: true, is_archived: false, overdraft_limit: null },
]

const CATEGORIES: CategoryView[] = [
  { id: 'cat-groceries', key: 'groceries', name: null, kind: 'expense', is_default: true, is_essential: false, is_archived: false },
  { id: 'cat-custom', key: null, name: 'Hobby', kind: 'expense', is_default: false, is_essential: false, is_archived: false },
]

const TRANSACTIONS: TransactionView[] = [
  {
    id: 'txn-expense', type: 'expense', status: 'cleared', source: 'manual',
    account_id: 'acc-ron', category_id: 'cat-groceries', amount: '125.5000', currency: 'RON',
    to_account_id: null, to_amount: null, to_currency: null,
    merchant: 'Magazin', description: null, occurred_at: '2026-07-20',
    base_amount: '125.5000', is_archived: false,
  },
  {
    id: 'txn-transfer', type: 'transfer', status: 'cleared', source: 'manual',
    account_id: 'acc-ron', category_id: null, amount: '100.0000', currency: 'RON',
    to_account_id: 'acc-ron-2', to_amount: '100.0000', to_currency: 'RON',
    merchant: null, description: 'Către numerar', occurred_at: '2026-07-19',
    base_amount: '100.0000', is_archived: false,
  },
  {
    id: 'txn-adjustment', type: 'adjustment', status: 'cleared', source: 'manual',
    account_id: 'acc-ron', category_id: null, amount: '-15.0000', currency: 'RON',
    to_account_id: null, to_amount: null, to_currency: null,
    merchant: null, description: 'Corecție comision bancar', occurred_at: '2026-07-18',
    base_amount: '-15.0000', is_archived: false,
  },
]

export function TransactionEditHarness() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 sm:px-6">
      <h1 className="text-xl font-semibold text-ink">Transaction edit harness</h1>
      <TransactionList
        transactions={TRANSACTIONS}
        accounts={ACCOUNTS}
        categories={CATEGORIES}
        language="ro"
      />
    </div>
  )
}
