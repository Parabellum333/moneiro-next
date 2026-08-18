import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useProfile } from '@/features/profile/useProfile'
import { useAccounts, useCategories, useTransactions } from '@/features/finance/useFinance'
import { MoneyView } from './MoneyView'
import { isMoneyTab } from './moneyContract'
import type { MoneyTab } from './moneyContract'

/**
 * Premium 1.0 Gate 9a — the Money CONTAINER.
 *
 * It reads the app's existing household-scoped hooks and hands their results
 * to the pure `MoneyView`. It adds no query, no service call, no RPC and no
 * migration — `useAccounts`, `useTransactions` and `useCategories` are exactly
 * the hooks that already existed, with their existing keys, scoping and
 * limits (asserted in `moneyContract.test.ts`).
 *
 * Tab and account selection live in the URL (`?tab=`, `?account=`), matching
 * the convention `PlansPage` already established, so both are deep-linkable
 * and survive a refresh. `accounts` is the default tab, which keeps every
 * pre-existing link to `/app/money` landing exactly where it always did.
 */
export function MoneyPage() {
  const { i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const [params, setParams] = useSearchParams()
  const profile = useProfile()
  const accountsQuery = useAccounts()
  const transactionsQuery = useTransactions()
  const categoriesQuery = useCategories()

  const requested = params.get('tab')
  const activeTab: MoneyTab = isMoneyTab(requested) ? requested : 'accounts'
  const selectedAccountId = params.get('account')

  const setTab = (tab: MoneyTab) => {
    const next = new URLSearchParams(params)
    next.set('tab', tab)
    // The selected account belongs to the accounts tab only; carrying it into
    // Transactions would leave a stale, invisible selection in the URL.
    if (tab !== 'accounts') next.delete('account')
    setParams(next, { replace: true })
  }

  const setSelectedAccount = (id: string | null) => {
    const next = new URLSearchParams(params)
    next.set('tab', 'accounts')
    if (id) next.set('account', id)
    else next.delete('account')
    setParams(next, { replace: true })
  }

  return (
    <MoneyView
      activeTab={activeTab}
      onTabChange={setTab}
      selectedAccountId={selectedAccountId}
      onSelectAccount={setSelectedAccount}
      accounts={{
        isLoading:
          (accountsQuery.isLoading || accountsQuery.isPending) && !accountsQuery.isError,
        isError: accountsQuery.isError,
        data: accountsQuery.data ?? [],
      }}
      transactions={{
        isLoading:
          (transactionsQuery.isLoading || transactionsQuery.isPending) &&
          !transactionsQuery.isError,
        isError: transactionsQuery.isError,
        data: transactionsQuery.data ?? [],
      }}
      categories={categoriesQuery.data ?? []}
      language={i18n.language}
      defaultCurrency={profile.data?.base_currency ?? 'RON'}
    />
  )
}
