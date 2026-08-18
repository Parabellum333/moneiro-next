import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight, FileText, Tag } from 'lucide-react'
import { PageHeader, Tabs } from '@/components/ui'
import type { AccountView, CategoryView, TransactionView } from '@/features/finance/model'
import { AccountsTab } from './components/AccountsTab'
import { TransactionsTab } from './components/TransactionsTab'
import type { MoneyTab } from './moneyContract'

export interface MoneyQueryState<T> {
  isLoading: boolean
  isError: boolean
  data: T
}

export interface MoneyViewProps {
  activeTab: MoneyTab
  onTabChange: (tab: MoneyTab) => void
  selectedAccountId: string | null
  onSelectAccount: (id: string | null) => void
  accounts: MoneyQueryState<AccountView[]>
  transactions: MoneyQueryState<TransactionView[]>
  categories: CategoryView[]
  language: string
  defaultCurrency: string
  /** Dev-preview only: opens the Transactions tab with a search already
   *  applied, so a capture can show a real filtered state. */
  initialSearch?: string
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
  categories,
  language,
  defaultCurrency,
  initialSearch,
}: MoneyViewProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('money:money.title')} />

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
                />
              ),
            },
            {
              value: 'transactions',
              label: t('money:money.tabTransactions'),
              content: (
                <TransactionsTab
                  transactions={transactions.data}
                  accounts={accounts.data}
                  categories={categories}
                  language={language}
                  isLoading={transactions.isLoading}
                  isError={transactions.isError}
                  initialSearch={initialSearch}
                />
              ),
            },
          ]}
        />
      </div>

      <MoneySecondaryLinks />
    </div>
  )
}

/**
 * The surfaces that keep their own routes and are reached from Money rather
 * than rebuilt inside it — Categories, Statements and the Currency Converter.
 * Every destination already exists; none of their business logic is touched.
 */
function MoneySecondaryLinks() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const links = [
    { to: '/app/money/categories', icon: Tag, label: t('money:money.openCategories') },
    { to: '/app/money/statements', icon: FileText, label: t('money:money.openStatements') },
    { to: '/app/money/converter', icon: ArrowLeftRight, label: t('money:money.openConverter') },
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
