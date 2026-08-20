import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useProfile } from '@/features/profile/useProfile'
import { useAccounts, useCategories } from '@/features/finance/useFinance'
import { MoneyView } from './MoneyView'
import { isMoneyTab } from './moneyContract'
import type { MoneyTab } from './moneyContract'
import { EMPTY_FILTERS, structuralFiltersOf } from './transactionFilters'
import type { TransactionFilterState } from './transactionFilters'
import { useTransactionCurrencies, useTransactionsPage } from './useTransactionsPage'

/**
 * Premium 1.0 Gate 9a — the Money CONTAINER.
 * Premium 1.0 Gate 9b-e-e-b — it now owns the transaction filter state.
 *
 * The filters are not a detail of the list any more: six of the seven are part
 * of the query key, because they are applied by the database. Owning them here,
 * next to the query they parameterise, is what makes "changing a filter starts
 * a new query at page 1" true by construction rather than by a `useEffect`.
 *
 * The seventh, `text`, is deliberately NOT in the key. It runs over the rows
 * already loaded, so keying on it would discard every loaded page on each
 * keystroke and re-fetch the same rows.
 *
 * Tab and account selection live in the URL (`?tab=`, `?account=`). The filter
 * state does not: it is transient UI state, and putting seven fields into the
 * URL would make every keystroke a history entry.
 */
export function MoneyPage() {
  const { i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const [params, setParams] = useSearchParams()
  const profile = useProfile()
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()

  const [filters, setFilters] = useState<TransactionFilterState>(EMPTY_FILTERS)
  const structural = useMemo(() => structuralFiltersOf(filters), [filters])

  const transactions = useTransactionsPage(structural)
  const currenciesQuery = useTransactionCurrencies()

  /**
   * The authoritative option list is the household-scoped RPC. The account
   * currencies are only a FALLBACK for while it is loading or if it failed —
   * they are a different set (an account with no transactions contributes a
   * currency the list has never seen, and a currency used only by an archived
   * account does not appear at all), so the two are never merged.
   */
  const currencyOptions = useMemo(() => {
    if (currenciesQuery.data && currenciesQuery.data.length > 0) return currenciesQuery.data
    const fromAccounts = new Set((accountsQuery.data ?? []).map((a) => a.currency))
    return [...fromAccounts].sort()
  }, [currenciesQuery.data, accountsQuery.data])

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
      transactions={transactions}
      filters={filters}
      onFiltersChange={setFilters}
      currencyOptions={currencyOptions}
      categories={categoriesQuery.data ?? []}
      language={i18n.language}
      defaultCurrency={profile.data?.base_currency ?? 'RON'}
    />
  )
}
