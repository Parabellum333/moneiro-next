import { useTranslation } from 'react-i18next'
import { ArrowDownLeft, ArrowUpRight, Minus } from 'lucide-react'
import { Alert, Badge, Button, Card, Skeleton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import type { LedgerRowView, LedgerView } from '../ledgerModel'

/**
 * Premium 1.0 Gate 9b-d-a — the per-account ledger, as a PURE section.
 *
 * No hooks that fetch, no Supabase, no router, no mutation: everything it
 * draws arrives as props, which is what lets the dev preview mount the real
 * section instead of a lookalike. `AccountDetailPage` passes it the same
 * props in production.
 *
 * It renders one row per operation that touched THIS account, with THIS
 * account's own signed effect and currency. It never converts, never sums
 * across currencies, and never shows a running balance it cannot justify.
 */
export interface AccountLedgerSectionProps {
  /** Null while the account itself has not resolved. */
  accountId: string | null
  accountCurrency: string
  /** `accounts.initial_balance` — shown only alongside a complete history. */
  canonicalBalance: string | null
  ledger: LedgerView | null
  isLoading: boolean
  isError: boolean
  language: string
  /** Resolves a counterparty account's name; returns null when unknown. */
  accountName: (accountId: string) => string | null
  /** Resolves a category's label; returns null when unknown or absent. */
  categoryLabel: (categoryId: string) => string | null
  /* --- Gate 9b-e-b: keyset pagination ------------------------------------ */
  /** More history exists beyond what is loaded. */
  hasNextPage?: boolean
  /** A next page is in flight. The button stays, disabled and busy. */
  isFetchingNextPage?: boolean
  /** The NEXT page failed. The pages already loaded stay on screen. */
  isNextPageError?: boolean
  /** How many pages are loaded — announced, and used for the retry label. */
  pageCount?: number
  onLoadMore?: () => void
}

export function AccountLedgerSection({
  accountId,
  accountCurrency,
  canonicalBalance,
  ledger,
  isLoading,
  isError,
  language,
  accountName,
  categoryLabel,
  hasNextPage = false,
  isFetchingNextPage = false,
  isNextPageError = false,
  pageCount = 0,
  onLoadMore,
}: AccountLedgerSectionProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  const money = (value: string, currency = accountCurrency) =>
    formatMoney(value, currency, language)

  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby="account-ledger-heading"
      data-ledger-section="account-ledger"
      data-ledger-account={accountId ?? ''}
      data-ledger-state={isLoading ? 'loading' : isError ? 'error' : 'ready'}
      data-ledger-truncated={ledger ? String(ledger.isTruncated) : ''}
      data-ledger-running-balance={ledger ? String(ledger.hasRunningBalance) : ''}
      data-ledger-loaded-count={ledger ? String(ledger.loadedCount) : ''}
      data-ledger-has-next-page={String(hasNextPage)}
      data-ledger-page-count={String(pageCount)}
      data-ledger-next-state={
        isFetchingNextPage ? 'loading' : isNextPageError ? 'error' : hasNextPage ? 'idle' : 'end'
      }
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h2 id="account-ledger-heading" className="text-lg font-semibold text-ink">
          {t('money:ledger.title')}
        </h2>
        <p className="max-w-prose text-sm text-ink-muted">{t('money:ledger.subtitle')}</p>
      </div>

      {isLoading && (
        <Card elevation="plain" className="flex flex-col gap-3 p-4">
          <p className="sr-only" role="status">
            {t('money:ledger.loading')}
          </p>
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-full" />
        </Card>
      )}

      {/* A failed ledger read is a SECTION failure: the account details above
          stay usable, and this says so rather than blanking the page. */}
      {!isLoading && isError && (
        <Alert tone="danger" title={t('money:ledger.error')}>
          {t('money:ledger.errorHint')}
        </Alert>
      )}

      {!isLoading && !isError && ledger && (
        <>
          {/* Truncation is disclosed BEFORE the rows, together with the reason
              the running balance is missing — never discovered afterwards. */}
          {ledger.isTruncated ? (
            <Alert tone="warning" title={t('money:ledger.partial', { count: ledger.loadedCount })}>
              {t('money:ledger.partialHint')}
            </Alert>
          ) : (
            ledger.loadedCount > 0 && (
              <p className="text-xs text-ink-subtle" role="status" data-ledger-completeness="complete">
                {t('money:ledger.complete', { count: ledger.loadedCount })}
              </p>
            )
          )}

          {ledger.rows.length === 0 ? (
            <Card elevation="plain" className="flex flex-col gap-2 p-4">
              <p className="text-sm text-ink-muted">
                {ledger.openingBalance !== null && canonicalBalance !== null
                  ? t('money:ledger.emptyWithOpening')
                  : t('money:ledger.empty')}
              </p>
              {ledger.openingBalance !== null && (
                <OpeningBalance value={ledger.openingBalance} money={money} />
              )}
            </Card>
          ) : (
            <ul className="flex min-w-0 flex-col gap-2" data-ledger-rows="">
              {ledger.rows.map((row) => (
                <LedgerRow
                  key={row.id}
                  row={row}
                  language={language}
                  money={money}
                  accountName={accountName}
                  categoryLabel={categoryLabel}
                />
              ))}

              {/* The opening balance closes the list, because the list runs
                  newest → oldest and this is where the history actually
                  starts. Shown only when that start is really in view — i.e.
                  only once the last page has been loaded. */}
              {ledger.openingBalance !== null && (
                <li>
                  <Card elevation="plain" className="p-3">
                    <OpeningBalance value={ledger.openingBalance} money={money} />
                  </Card>
                </li>
              )}
            </ul>
          )}

          {/* Gate 9b-e-b — an explicit control, never infinite scroll: a
              request must not fire because the user happened to scroll near
              the fixed mobile bar, and a failure must be retryable in place. */}
          {(hasNextPage || isNextPageError) && (
            <div className="flex flex-col gap-2" data-ledger-load-more="">
              {isNextPageError && (
                <Alert tone="danger" title={t('money:ledger.nextPageError')}>
                  {t('money:ledger.nextPageErrorHint')}
                </Alert>
              )}
              <Button
                variant="secondary"
                onClick={onLoadMore}
                disabled={isFetchingNextPage}
                loading={isFetchingNextPage}
                className="min-h-11 self-start"
                data-ledger-action={isNextPageError ? 'retry' : 'load-more'}
              >
                {isNextPageError
                  ? t('money:ledger.retry')
                  : isFetchingNextPage
                    ? t('money:ledger.loadingMore')
                    : t('money:ledger.loadMore')}
              </Button>
            </div>
          )}

          {/* The count is announced politely after each append, so a screen
              reader learns the list grew without the focus moving. */}
          <p className="sr-only" role="status" aria-live="polite">
            {ledger.isTruncated
              ? t('money:ledger.loadedSoFar', { count: ledger.loadedCount })
              : t('money:ledger.complete', { count: ledger.loadedCount })}
          </p>
        </>
      )}
    </section>
  )
}

function OpeningBalance({
  value,
  money,
}: {
  value: string
  money: (value: string) => string
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  return (
    <div className="flex min-w-0 flex-col gap-1" data-ledger-opening-balance={value}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-ink">{t('money:ledger.openingBalance')}</span>
        <span
          className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-ink"
          data-ledger-field="opening"
        >
          {money(value)}
        </span>
      </div>
      <p className="text-xs text-ink-subtle">{t('money:ledger.openingBalanceHint')}</p>
    </div>
  )
}

function LedgerRow({
  row,
  language,
  money,
  accountName,
  categoryLabel,
}: {
  row: LedgerRowView
  language: string
  money: (value: string, currency?: string) => string
  accountName: (accountId: string) => string | null
  categoryLabel: (categoryId: string) => string | null
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  const counterparty = row.counterpartyAccountId ? accountName(row.counterpartyAccountId) : null
  const category = row.categoryId ? categoryLabel(row.categoryId) : null

  const operationLabel =
    row.transferLeg === 'destination'
      ? counterparty
        ? t('money:ledger.transferFrom', { account: counterparty })
        : t('money:ledger.transferFromUnknown')
      : row.transferLeg === 'source'
        ? counterparty
          ? t('money:ledger.transferTo', { account: counterparty })
          : t('money:ledger.transferToUnknown')
        : tk(t, `money:ledger.type.${row.type}`)

  // The sign is carried by the number itself, by an icon WITH a text label,
  // and by the screen-reader sentence below — never by colour alone.
  const DirectionIcon =
    row.direction > 0 ? ArrowDownLeft : row.direction < 0 ? ArrowUpRight : Minus
  const directionWord =
    row.direction > 0
      ? t('money:ledger.increase')
      : row.direction < 0
        ? t('money:ledger.decrease')
        : t('money:ledger.noChange')

  return (
    <li
      data-ledger-row={row.id}
      data-ledger-direction={String(row.direction)}
      data-ledger-transfer-leg={row.transferLeg ?? ''}
    >
      <Card elevation="plain" className="flex min-w-0 flex-col gap-1 p-3">
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="min-w-0 break-words text-sm font-medium text-ink">
            {row.description || row.merchant || t('money:ledger.noDescription')}
          </span>
          <span
            className={
              'shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums ' +
              (row.direction > 0 ? 'text-positive' : row.direction < 0 ? 'text-ink' : 'text-ink-muted')
            }
            data-ledger-field="effect"
            data-ledger-effect={row.effect}
            data-ledger-currency={row.currency}
          >
            {/* An explicit `+` for an increase; the minus is already in the
                number. `formatMoney` never truncates. */}
            {row.direction > 0 ? '+' : ''}
            {money(row.effect, row.currency)}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
          <span data-ledger-field="date" className="tabular-nums">
            {formatIsoDate(row.occurredOn.slice(0, 10), language)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <DirectionIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {operationLabel}
          </span>
          {category && (
            <>
              <span aria-hidden="true">·</span>
              <span>{category}</span>
            </>
          )}
          <Badge tone={row.status === 'cleared' ? 'positive' : 'neutral'}>
            {tk(t, `money:ledger.status.${row.status}`)}
          </Badge>
        </div>

        {/* The direction in words, for a screen reader — the icon and the
            colour are decoration on top of this, not the message. */}
        <span className="sr-only">{directionWord}</span>

        {row.runningBalance !== null && (
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border/60 pt-1 text-xs">
            <span className="text-ink-subtle">{t('money:ledger.runningBalance')}</span>
            <span
              className="shrink-0 whitespace-nowrap tabular-nums text-ink"
              data-ledger-field="running-balance"
              data-ledger-running={row.runningBalance}
            >
              {money(row.runningBalance)}
            </span>
          </div>
        )}
      </Card>
    </li>
  )
}
