import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Undo2, RotateCcw } from 'lucide-react'
import { Alert, Badge, Button, ConfirmDialog, IconButton, Skeleton, Switch } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import type { DebtPaymentView } from '../model'

export interface DebtPaymentHistoryProps {
  /** The loaded page(s), newest first. Never the whole history. */
  payments: DebtPaymentView[]
  currency: string
  isLoading: boolean
  /** A FIRST-page failure: there is nothing to show. */
  isError: boolean
  hasNextPage: boolean
  isFetchingNextPage: boolean
  /** A NEXT-page failure. What is already on screen stays and stays correct. */
  isNextPageError: boolean
  onLoadMore: () => void
  /** Retries the FIRST page. A next-page failure retries through `onLoadMore`. */
  onRetry: () => void
  onReverse: (paymentId: string) => void
  /** Gate 11-b — puts a reversed payment back. */
  onRestore: (paymentId: string) => void
  /** Write affordances are HIDDEN from a viewer, not shown and then refused. */
  canWrite: boolean
  /** Whether reversed payments are part of the loaded set. */
  includeArchived: boolean
  onIncludeArchivedChange: (next: boolean) => void
  /** The payment currently being reversed, so only its control shows progress. */
  reversingId?: string | null
  restoringId?: string | null
  /** A refusal from the last reverse or restore — already translated. */
  mutationError?: string | null
  /** A success notice — already translated. */
  mutationNotice?: string | null
  /**
   * Reversed payments, from the database summary — never counted from the
   * loaded rows, which contain them only when `includeArchived` is on.
   */
  reversedCount?: number
}

/**
 * Premium 1.0 Gate 10-b / 11-b — one debt's payment history, as a PURE view.
 *
 * It holds no query and no mutation: the container owns both and passes the
 * loaded page down. That is what makes every state below reachable in a test
 * and in the dev harness without a database.
 *
 * It also never claims to show everything. The count line says "the most recent
 * N" while more remain and "N payments" only once the end is really reached.
 *
 * Gate 11-b adds the other half of the lifecycle. Reversing a payment moves
 * money and moves the debt's schedule, so it now asks first, reports what
 * happened, and — when the database refuses — says why. Before this gate the
 * control fired immediately, showed nothing on success, and swallowed the most
 * likely refusal entirely (F-11-2).
 */
export function DebtPaymentHistory({
  payments,
  currency,
  isLoading,
  isError,
  hasNextPage,
  isFetchingNextPage,
  isNextPageError,
  onLoadMore,
  onRetry,
  onReverse,
  onRestore,
  canWrite,
  includeArchived,
  onIncludeArchivedChange,
  reversingId = null,
  restoringId = null,
  mutationError = null,
  mutationNotice = null,
  reversedCount = 0,
}: DebtPaymentHistoryProps) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'debts'])
  const money = (v: string, cur = currency) => formatMoney(v, cur, i18n.language)
  const day = (v: string) => formatIsoDate(v, i18n.language)

  /**
   * Which payment the confirmation is about — UI state, not query state, so it
   * belongs here rather than in the container. Holding the whole row (not just
   * the id) means the dialog can name the amount and the date without looking
   * anything up.
   */
  const [confirming, setConfirming] = useState<DebtPaymentView | null>(null)

  /** The toggle is offered whenever a reversal exists to be found. */
  const toggle = (reversedCount > 0 || includeArchived) && (
    <div data-debt-history-toggle="">
      <Switch
        label={t('debts:debtPay.showReversed')}
        checked={includeArchived}
        onChange={(e) => onIncludeArchivedChange(e.target.checked)}
      />
    </div>
  )

  if (isLoading) {
    return (
      <div className="flex flex-col gap-2" data-debt-history="loading">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    )
  }

  // A failed first page is NOT an empty history. Saying "no payments recorded"
  // when the request failed would be a claim about the data we do not have.
  if (isError) {
    return (
      <div className="flex flex-col gap-2" data-debt-history="error">
        <Alert tone="danger">{t('debts:debtPay.historyError')}</Alert>
        <Button
          variant="secondary"
          onClick={onRetry}
          className="min-h-11 self-start"
          data-debt-history-action="retry"
        >
          {t('debts:debtPay.historyRetry')}
        </Button>
      </div>
    )
  }

  if (payments.length === 0) {
    return (
      <div className="flex flex-col gap-2" data-debt-history="empty">
        {mutationError && <Alert tone="danger">{mutationError}</Alert>}
        {mutationNotice && <Alert tone="positive">{mutationNotice}</Alert>}
        <p className="text-sm text-ink-subtle">
          {/* Two different emptinesses: nothing was ever paid, or the reversed
              ones are simply not being shown right now. */}
          {includeArchived
            ? t('debts:debtPay.noHistory')
            : reversedCount > 0
              ? t('debts:debtPay.noActiveHistory')
              : t('debts:debtPay.noHistory')}
        </p>
        {reversedCount > 0 && (
          <p className="text-xs text-ink-subtle">
            {t('debts:debtPay.reversedCount', { count: reversedCount })}
          </p>
        )}
        {toggle}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3" data-debt-history="list">
      {mutationError && (
        <div data-debt-history-error="">
          <Alert tone="danger">{mutationError}</Alert>
        </div>
      )}
      {mutationNotice && (
        <div data-debt-history-notice="">
          <Alert tone="positive">{mutationNotice}</Alert>
        </div>
      )}

      <ul className="flex flex-col gap-2">
        {payments.map((p) => {
          const reversed = p.is_archived
          return (
            <li
              key={p.id}
              // The row's identity, so a duplicate reaching the list is
              // detectable from the DOM rather than inferred from its text.
              data-debt-payment={p.id}
              data-debt-payment-reversed={reversed ? '' : undefined}
              // A reversed row is set apart by a dashed border, a struck-through
              // amount and a badge — NOT by fading it out. `opacity-60` composited
              // every foreground in the row against the page and pushed five of
              // them under 4.5:1, `text-ink-muted` among them, which passes at
              // full strength everywhere else in the app. State that is carried
              // by opacity alone is also state a low-vision reader loses first.
              className={
                reversed
                  ? 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border p-3 text-sm'
                  : 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm'
              }
            >
              <div className="flex min-w-0 flex-col">
                <span className="font-medium text-ink">
                  <span className={reversed ? 'line-through text-ink-muted' : undefined}>
                    {money(p.total_source_amount, p.source_currency)}
                  </span>
                  <Badge tone="neutral" className="ms-2">
                    {tk(t, `debts:debtPay.kind_${p.payment_kind}`)}
                  </Badge>
                  {reversed && (
                    <Badge tone="warning" className="ms-2">
                      {t('debts:debtPay.reversedBadge')}
                    </Badge>
                  )}
                </span>
                <span className="text-ink-muted">
                  {t('debts:debtPay.principal')} {money(p.principal_source_amount, p.source_currency)}
                  {' · '}
                  {t('debts:debtPay.interest')} {money(p.interest_source_amount, p.source_currency)}
                  {' · '}
                  {t('debts:debtPay.fee')} {money(p.fee_source_amount, p.source_currency)}
                </span>
                {/* The stored value is `YYYY-MM-DD`. Rendering it raw showed a
                    machine date to a person; `formatIsoDate` pins the output to
                    the exact day stored, in the reader's own locale. */}
                <span className="text-xs text-ink-subtle">{day(p.payment_date)}</span>
              </div>

              {/* Hidden from a viewer entirely — never rendered disabled just
                  to be refused by the server afterwards. */}
              {canWrite &&
                (reversed ? (
                  <IconButton
                    label={t('debts:debtPay.restore')}
                    icon={<RotateCcw className="h-5 w-5" />}
                    onClick={() => onRestore(p.id)}
                    disabled={restoringId === p.id}
                    data-debt-payment-action="restore"
                  />
                ) : (
                  <IconButton
                    label={t('debts:debtPay.reverse')}
                    icon={<Undo2 className="h-5 w-5" />}
                    onClick={() => setConfirming(p)}
                    disabled={reversingId === p.id}
                    data-debt-payment-action="reverse"
                  />
                ))}
            </li>
          )
        })}
      </ul>

      {/* An explicit control, never infinite scroll: a request must not fire
          because the reader happened to scroll, and a failure must be
          retryable exactly where it happened. */}
      {(hasNextPage || isNextPageError) && (
        <div className="flex flex-col gap-2" data-debt-history-more="">
          {isNextPageError && <Alert tone="danger">{t('debts:debtPay.loadMoreError')}</Alert>}
          <Button
            variant="secondary"
            onClick={onLoadMore}
            disabled={isFetchingNextPage}
            loading={isFetchingNextPage}
            className="min-h-11 self-start"
            data-debt-history-action={isNextPageError ? 'retry' : 'load-more'}
          >
            {isNextPageError
              ? t('debts:debtPay.historyRetry')
              : isFetchingNextPage
                ? t('debts:debtPay.loadingMore')
                : t('debts:debtPay.loadMore')}
          </Button>
        </div>
      )}

      {toggle}

      <p className="text-xs text-ink-subtle" role="status" aria-live="polite">
        {hasNextPage
          ? t('debts:debtPay.loadedCountPartial', { count: payments.length })
          : t('debts:debtPay.loadedCount', { count: payments.length })}
        {reversedCount > 0 && ` ${t('debts:debtPay.reversedCount', { count: reversedCount })}`}
      </p>

      {/* Reversing moves money AND the debt's schedule. It asks first, and the
          question names the amount and the day so the answer is about a
          specific payment rather than about whichever row was under the
          cursor. */}
      <ConfirmDialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        onConfirm={() => {
          if (!confirming) return
          onReverse(confirming.id)
          setConfirming(null)
        }}
        title={t('debts:debtPay.reverseConfirmTitle')}
        body={
          confirming
            ? t('debts:debtPay.reverseConfirmBody', {
                amount: money(confirming.total_source_amount, confirming.source_currency),
                date: day(confirming.payment_date),
              })
            : ''
        }
        confirmLabel={t('debts:debtPay.reverse')}
        cancelLabel={t('common:cancel')}
        closeLabel={t('common:close')}
        pending={reversingId !== null}
      />
    </div>
  )
}
