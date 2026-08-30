import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight, FileText, Tag } from 'lucide-react'
import { ErrorState, PageHeader, Tabs } from '@/components/ui'
import type { AccountView, CategoryView } from '@/features/finance/model'
import type { TransactionsPagination } from './useTransactionsPage'
import type { TransactionFilterState } from './transactionFilters'
import { AccountsTab } from './components/AccountsTab'
import { TransactionsTab } from './components/TransactionsTab'
import type { MoneyTab } from './moneyContract'

export interface MoneyQueryState<T> {
  isLoading: boolean
  isError: boolean
  hasStaleError?: boolean
  data: T
  onRetry?: () => void
}

export interface MoneyViewProps {
  activeTab: MoneyTab
  onTabChange: (tab: MoneyTab) => void
  selectedAccountId: string | null
  onSelectAccount: (id: string | null) => void
  accounts: MoneyQueryState<AccountView[]>
  /**
   * Gate 9b-e-e-b — the paginated transactions state. Not a `MoneyQueryState`
   * any more: an infinite query has states a single query does not (a
   * next-page failure that must not blank the list, an end-reached flag that
   * decides whether a total may be stated at all).
   */
  transactions: TransactionsPagination
  showArchivedTransactions: boolean
  onShowArchivedTransactionsChange: (show: boolean) => void
  /** The filter state lives in the container: six of the seven are in the
   *  query key, so the query and the filters cannot be owned separately. */
  filters: TransactionFilterState
  onFiltersChange: (filters: TransactionFilterState) => void
  /** Household-scoped currency options, never derived from the loaded pages. */
  currencyOptions: string[]
  categories: CategoryView[]
  referenceDataError?: boolean
  onRetryReferenceData?: () => void
  language: string
  defaultCurrency: string
  /** Gate 12-b — § 6 Advanced-only Money tools (statements, converter). */
  showAdvancedTools: boolean
}

/**
 * Premium 1.0 Gate 9a — Money as one coherent space, as a pure, prop-driven
 * view.
 *
 * It owns the tab structure and the secondary destinations; it owns no data
 * fetching at all, so the page container and the dev harness render the exact
 * same components from live hooks and from static fixtures respectively —
 * there is no second implementation of any Money surface anywhere.
 *
 * Debts and Savings deliberately stay in Plans (Gate 3a). Categories,
 * Statements, Transfer and the Currency Converter keep their own routes and
 * flows untouched; Money only offers clearer access to them.
 */
export function MoneyView({
  activeTab,
  onTabChange,
  selectedAccountId,
  onSelectAccount,
  accounts,
  transactions,
  showArchivedTransactions,
  onShowArchivedTransactionsChange,
  filters,
  onFiltersChange,
  currencyOptions,
  categories,
  referenceDataError = false,
  onRetryReferenceData,
  language,
  defaultCurrency,
  showAdvancedTools,
}: MoneyViewProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('money:money.title')} />

      {referenceDataError && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={onRetryReferenceData}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      )}

      {activeTab === 'accounts' && accounts.hasStaleError && (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={accounts.onRetry}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      )}

      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <Tabs
          aria-label={t('money:money.title')}
          value={activeTab}
          onValueChange={(value) => onTabChange(value as MoneyTab)}
          items={[
            {
              value: 'accounts',
              label: t('money:money.tabAccounts'),
              content: (
                <AccountsTab
                  accounts={accounts.data}
                  language={language}
                  isLoading={accounts.isLoading}
                  isError={accounts.isError}
                  selectedId={selectedAccountId}
                  onSelect={onSelectAccount}
                  defaultCurrency={defaultCurrency}
                  onRetry={accounts.onRetry}
                />
              ),
            },
            {
              value: 'transactions',
              label: t('money:money.tabTransactions'),
              content: (
                <TransactionsTab
                  pagination={transactions}
                  showArchived={showArchivedTransactions}
                  onShowArchivedChange={onShowArchivedTransactionsChange}
                  filters={filters}
                  onFiltersChange={onFiltersChange}
                  accounts={accounts.data}
                  categories={categories}
                  currencyOptions={currencyOptions}
                  language={language}
                />
              ),
            },
          ]}
        />
      </div>

      <MoneySecondaryLinks showAdvancedTools={showAdvancedTools} />
    </div>
  )
}

/**
 * The surfaces that keep their own routes and are reached from Money rather
 * than rebuilt inside it — Categories, Statements and the Currency Converter.
 * Every destination already exists; none of their business logic is touched.
 */
function MoneySecondaryLinks({ showAdvancedTools }: { showAdvancedTools: boolean }) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const links = [
    // Categories stays in both modes — § 6 keeps "add/use" out of Advanced.
    { to: '/app/money/categories', icon: Tag, label: t('money:money.openCategories') },
    // Statements and the converter are § 6 Advanced-only: hidden from the
    // primary navigation in Simple, still REACHABLE by URL (§ 7). Nothing is
    // deleted and no import history becomes unreachable — the guard explains
    // and offers the switch.
    ...(showAdvancedTools
      ? [
          { to: '/app/money/statements', icon: FileText, label: t('money:money.openStatements') },
          { to: '/app/money/converter', icon: ArrowLeftRight, label: t('money:money.openConverter') },
        ]
      : []),
  ]

  return (
    <section aria-labelledby="money-secondary" className="flex flex-col gap-3">
      <h2 id="money-secondary" className="text-sm font-semibold text-ink-muted">
        {t('money:money.secondaryTitle')}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {links.map(({ to, icon: Icon, label }) => (
          <li key={to}>
            <Link
              to={to}
              className="inline-flex min-h-touch items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <Icon className="h-4 w-4 text-ink-subtle" aria-hidden="true" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
