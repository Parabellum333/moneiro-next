import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useProfile } from '@/features/profile/useProfile'
import { useDisplayMode } from '@/features/displayMode/useDisplayMode'
import { AdvancedRedirectNotice } from '@/features/displayMode/AdvancedRouteGuard'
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
 * Premium 1.0 Gate 9b-e-g — the seventh, `text`, joined them. It is applied by
 * the database now, so it belongs in the key: the pages loaded for a previous
 * term answered a different question, and continuing to show them would be
 * showing stale results.
 *
 * That is also why the term is DEBOUNCED here rather than passed straight
 * through. Before this gate the filter cost nothing — Gate 9a's contract says
 * in as many words that "no request is issued by any control", because nothing
 * was fetched per keystroke. Keying the query directly on the input would have
 * quietly replaced that with one round trip per character. The input stays
 * fully responsive because it renders from `filters.text` immediately; only
 * the QUERY waits for the term to settle.
 *
 * Tab and account selection live in the URL (`?tab=`, `?account=`). The filter
 * state does not: it is transient UI state, and putting seven fields into the
 * URL would make every keystroke a history entry.
 */

/**
 * How long the term must stop changing before it is sent.
 *
 * Long enough that ordinary typing produces one request rather than one per
 * character, short enough that it still feels like live search. Exported so
 * the test asserts this number instead of restating a magic one.
 */
export const SEARCH_DEBOUNCE_MS = 300

export function MoneyPage() {
  const { i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const [params, setParams] = useSearchParams()
  const profile = useProfile()
  const displayMode = useDisplayMode()
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()

  const [filters, setFilters] = useState<TransactionFilterState>(EMPTY_FILTERS)
  const [showArchivedTransactions, setShowArchivedTransactions] = useState(false)

  /**
   * The term the QUERY uses, which trails the input.
   *
   * Clearing is deliberately NOT debounced: emptying the box is a request to
   * see everything again, and making the user wait 300ms to be told that is
   * the one case where the delay is felt as lag rather than as smoothness.
   */
  const [debouncedText, setDebouncedText] = useState('')
  const textRef = useRef(filters.text)
  textRef.current = filters.text

  useEffect(() => {
    if (filters.text.trim() === '') {
      setDebouncedText(filters.text)
      return
    }
    const timer = setTimeout(() => setDebouncedText(textRef.current), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [filters.text])

  const structural = useMemo(
    () => structuralFiltersOf({ ...filters, text: debouncedText }),
    [filters, debouncedText],
  )

  const transactions = useTransactionsPage(structural, showArchivedTransactions)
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
    <>
      {/* Shown only after an Advanced tool route redirected here (§ 7). */}
      <AdvancedRedirectNotice />
      <MoneyView
      activeTab={activeTab}
      onTabChange={setTab}
      selectedAccountId={selectedAccountId}
      onSelectAccount={setSelectedAccount}
      accounts={{
        isLoading:
          (accountsQuery.isLoading || accountsQuery.isPending) && !accountsQuery.isError,
        isError: accountsQuery.isError && accountsQuery.data === undefined,
        hasStaleError: accountsQuery.isError && accountsQuery.data !== undefined,
        data: accountsQuery.data ?? [],
        onRetry: () => {
          void accountsQuery.refetch()
        },
      }}
      transactions={transactions}
      showArchivedTransactions={showArchivedTransactions}
      onShowArchivedTransactionsChange={setShowArchivedTransactions}
      filters={filters}
      onFiltersChange={setFilters}
      currencyOptions={currencyOptions}
      categories={categoriesQuery.data ?? []}
      referenceDataError={
        activeTab === 'transactions' &&
        (categoriesQuery.isError || currenciesQuery.isError)
      }
      onRetryReferenceData={() => {
        void Promise.all([categoriesQuery.refetch(), currenciesQuery.refetch()])
      }}
      language={i18n.language}
      defaultCurrency={profile.data?.base_currency ?? 'RON'}
      showAdvancedTools={displayMode.isVisible('statements.nav')}
      />
    </>
  )
}
