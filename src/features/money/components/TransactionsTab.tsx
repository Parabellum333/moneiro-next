import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, ReceiptText, SearchX } from 'lucide-react'
import { Alert, Button, EmptyState, ErrorState, Skeleton } from '@/components/ui'
import { TransactionList } from '@/features/finance/components/TransactionList'
import { useTransactionTags } from '@/features/finance/useTransactionTags'
import { TransactionFormModal } from '@/features/finance/components/TransactionFormModal'
import { ReviewInboxButton } from '@/features/finance/components/ReviewInboxButton'
import type { AccountView, CategoryView } from '@/features/finance/model'
import { DESKTOP_ADD_BUTTON_CLASS } from '../moneyContract'
import {
  EMPTY_FILTERS,
  hasActiveFilters,
  hasStructuralFilters,
  hasTextFilter,
  TRANSACTION_TYPE_OPTIONS,
} from '../transactionFilters'
import type { TransactionFilterState } from '../transactionFilters'
import type { TransactionsPagination } from '../useTransactionsPage'
import { TransactionFilterBar } from './TransactionFilterBar'
import { SavedViewsBar } from './SavedViewsBar'
import { useSavedViews } from '../useSavedViews'

/**
 * Premium 1.0 Gate 9a — Money's real Transactions tab.
 * Premium 1.0 Gate 9b-e-e-b — now paginated by keyset.
 *
 * Reuses the existing `TransactionList` (with its inline edit/archive and its
 * own confirmation) and the existing `TransactionFormModal` for create — there
 * is no second list, no second form, no second validation and no second
 * payload anywhere.
 *
 * Gate 9b-e-g — ALL SEVEN filters are applied by the database now, search
 * included, so an empty result really is empty and the rows the query returns
 * ARE the result. Three consequences, all of them removals:
 *
 *   * the "no match in the transactions loaded" state is gone. It existed
 *     because the search could not see unloaded history; it can now, so
 *     reporting a partial answer would be describing a limitation that no
 *     longer exists.
 *   * the scope note beside the count is gone, for the same reason.
 *   * nothing is narrowed in the browser, so there is no second count.
 *
 * There is still no total count. A count would be a second full scan of the
 * filtered set for a number that is stale the moment a concurrent write lands,
 * so the honest pair is the loaded count plus whether the end was reached.
 */
export function TransactionsTab({
  pagination,
  showArchived,
  onShowArchivedChange,
  filters,
  onFiltersChange,
  accounts,
  categories,
  currencyOptions,
  language,
}: {
  pagination: TransactionsPagination
  showArchived: boolean
  onShowArchivedChange: (show: boolean) => void
  filters: TransactionFilterState
  onFiltersChange: (filters: TransactionFilterState) => void
  accounts: AccountView[]
  categories: CategoryView[]
  /** Household-scoped currency options — never derived from the loaded pages. */
  currencyOptions: string[]
  language: string
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const [expanded, setExpanded] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  // Track C, CI-C9 — saved filter sets of this browser.
  const savedViews = useSavedViews()

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.is_archived), [accounts])
  // Not narrowed, not re-sorted, not de-duplicated: these rows are exactly what
  // the database matched, in the order it matched them.
  const rows = pagination.rows
  // Track C, CI-C2 — tags for the rows on screen only.
  const tags = useTransactionTags(rows.map((r) => r.id))

  const structural = hasStructuralFilters(filters)
  const textActive = hasTextFilter(filters)
  const anyFilter = hasActiveFilters(filters)

  if (pagination.isError) {
    return (
      <div data-money-state="error" data-money-section="transactions">
        <ErrorState
          tone="warning"
          title={t('money:money.sectionErrorTitle')}
          onRetry={pagination.retry}
          retryLabel={t('common:retry')}
        >
          {t('money:money.sectionErrorBody')}
        </ErrorState>
      </div>
    )
  }

  if (pagination.isLoading) {
    return (
      <div
        className="flex flex-col gap-3"
        data-money-state="loading"
        data-money-section="transactions"
      >
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const addButton = (
    <Button
      leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}
      onClick={() => setCreateOpen(true)}
      disabled={activeAccounts.length === 0}
      data-testid="money-add-transaction"
    >
      {t('money:money.addTransaction')}
    </Button>
  )

  /** Nothing at all, and no filter to blame — the household really is empty. */
  const databaseEmpty = !showArchived && rows.length === 0 && !structural && !textActive
  const archivedEmpty = showArchived && rows.length === 0
  /** Structural filters only, run over the WHOLE household, matched nothing. */
  const structuralEmpty = rows.length === 0 && structural && !textActive
  /**
   * A search matched nothing. Since Gate 9b-e-g this is ABSOLUTE — the term
   * was compared against every non-archived row in the household, not against
   * a downloaded prefix of it — so there is no longer a partial variant of
   * this state to distinguish it from.
   */
  const searchEmpty = rows.length === 0 && textActive

  const loadMore = pagination.hasNextPage ? (
    <div className="flex flex-col gap-2" data-money-section="transactions-more">
      {/* The control stays in the DOM while the next page loads — replacing it
          with a spinner would move focus and lose the button the user is
          about to press again. */}
      <Button
        variant="secondary"
        onClick={pagination.fetchNextPage}
        disabled={pagination.isFetchingNextPage}
        aria-busy={pagination.isFetchingNextPage}
        className="min-h-touch self-start"
        data-txn-action={pagination.isNextPageError ? 'retry' : 'load-more'}
      >
        {pagination.isFetchingNextPage
          ? t('money:money.loadingMore')
          : pagination.isNextPageError
            ? t('common:retry')
            : t('money:money.loadMore')}
      </Button>
      {/* A next-page failure is not a section failure: everything already on
          screen was really loaded and stays exactly where it is. */}
      {pagination.isNextPageError && (
        <div data-money-state="next-page-error">
          <Alert tone="warning">
            <p>{t('money:money.nextPageError')}</p>
            <p className="text-sm">{t('money:money.nextPageErrorHint')}</p>
          </Alert>
        </div>
      )}
    </div>
  ) : null

  return (
    <div
      className="flex flex-col gap-4"
      data-txn-loaded-count={String(pagination.loadedCount)}
      data-txn-rendered-count={String(rows.length)}
      data-txn-has-next-page={String(pagination.hasNextPage)}
      data-txn-end-reached={String(pagination.endReached)}
      data-txn-page-count={String(pagination.pageCount)}
      data-txn-text-active={String(textActive)}
      data-txn-search-server-side="true"
      data-txn-structural-active={String(structural)}
      data-txn-lifecycle-view={showArchived ? 'archived' : 'active'}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight text-ink">
          {t('money:money.tabTransactions')}
        </h2>
        {/* Gate 9a.1, Finding D — below `lg` the desktop FAB is absent and the
            bottom bar's centre button is THE Add action, so a page-level Add
            button here would be a second, competing mechanism for the same
            thing. */}
        <div className="flex flex-wrap gap-2">
          {/* Track C, CI-C5 — appears only while something waits for review. */}
          {!showArchived && <ReviewInboxButton categories={categories} language={language} />}
          <Button
            variant="secondary"
            onClick={() => onShowArchivedChange(!showArchived)}
            data-testid="money-toggle-archived-transactions"
          >
            {t(showArchived ? 'money:txn.hideArchived' : 'money:txn.showArchived')}
          </Button>
          {!showArchived && !databaseEmpty && (
            <div className={DESKTOP_ADD_BUTTON_CLASS}>{addButton}</div>
          )}
        </div>
      </div>

      {archivedEmpty ? (
        <div data-money-state="archived-empty" data-money-section="transactions">
          <EmptyState
            icon={ReceiptText}
            title={t('money:txn.archivedEmptyTitle')}
            description={t('money:txn.archivedEmptyBody')}
          />
        </div>
      ) : databaseEmpty ? (
        <div data-money-state="empty" data-money-section="transactions">
          <EmptyState
            icon={ReceiptText}
            title={t('money:money.transactionsEmptyTitle')}
            description={t('money:money.transactionsEmptyBody')}
            actions={activeAccounts.length > 0 ? addButton : undefined}
          />
        </div>
      ) : (
        <>
          {!showArchived && (
            <TransactionFilterBar
              filters={filters}
              onChange={onFiltersChange}
              onReset={() => onFiltersChange(EMPTY_FILTERS)}
              accounts={activeAccounts}
              categories={categories}
              currencies={currencyOptions}
              types={TRANSACTION_TYPE_OPTIONS}
              expanded={expanded}
              onToggleExpanded={() => setExpanded((v) => !v)}
            />
          )}

          {!showArchived && (
            <SavedViewsBar
              filters={filters}
              onApply={onFiltersChange}
              views={savedViews.views}
              onSave={savedViews.save}
            />
          )}

          {/* The loaded count and whether the end was reached, announced
              together. There is no total: the database is never asked for one,
              so none is ever stated.

              Gate 9b-e-g removed the scope note that used to sit here. It
              said the search had only checked the loaded rows, which is no
              longer true — and a disclaimer about a limitation that has been
              fixed is just as misleading as no disclaimer was before it. */}
          <p
            className="text-sm text-ink-muted"
            role="status"
            aria-live="polite"
            data-testid="txn-results-summary"
          >
            {pagination.endReached
              ? t('money:money.allLoaded', { count: pagination.loadedCount })
              : t('money:money.loadedSoFar', { count: pagination.loadedCount })}
          </p>

          {!showArchived && structuralEmpty && (
            <div data-money-state="structural-filter-empty" data-money-section="transactions">
              <EmptyState
                icon={SearchX}
                title={t('money:money.filteredEmptyTitle')}
                description={t('money:money.filteredEmptyBody')}
                actions={
                  <Button variant="secondary" onClick={() => onFiltersChange(EMPTY_FILTERS)}>
                    {t('money:money.filtersReset')}
                  </Button>
                }
              />
            </div>
          )}

          {/* The search ran over the whole household, so this IS the answer. */}
          {!showArchived && searchEmpty && (
            <div data-money-state="search-empty" data-money-section="transactions">
              <EmptyState
                icon={SearchX}
                title={t('money:money.searchEmptyTitle')}
                description={t('money:money.searchEmptyBody')}
                actions={
                  anyFilter ? (
                    <Button variant="secondary" onClick={() => onFiltersChange(EMPTY_FILTERS)}>
                      {t('money:money.filtersReset')}
                    </Button>
                  ) : undefined
                }
              />
            </div>
          )}

          {rows.length > 0 && (
            <TransactionList
              transactions={rows}
              accounts={accounts}
              categories={categories}
              language={language}
              tagsById={tags.data}
            />
          )}

          {loadMore}
        </>
      )}

      {/* The SAME modal the global Add flow opens — same schema, same payload,
          same household isolation, same cache invalidation. */}
      <TransactionFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        accounts={activeAccounts}
        categories={categories}
      />
    </div>
  )
}
