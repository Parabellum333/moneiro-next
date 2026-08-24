import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Receipt as ReceiptIcon } from 'lucide-react'
import { Alert, Button, Skeleton } from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { cn } from '@/lib/cn'
import { useReceipts } from './useReceiptTransactions'
import { ReceiptDetailModal } from './ReceiptDetailModal'

/**
 * Etapa 4C — Documents → Receipts. A real, accessible list of saved receipts
 * (merchant, date, total and the amount charged to the account); each opens a
 * detail view linked to its transaction. The photo is never shown — it was
 * never kept.
 */
export function ReceiptsListPage({
  headingLevel = 1,
  embedded = false,
}: {
  headingLevel?: 1 | 2
  embedded?: boolean
} = {}) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'receipts'])
  const [includeArchived, setIncludeArchived] = useState(false)
  const receipts = useReceipts(includeArchived)
  const [selected, setSelected] = useState<string | null>(null)

  const rows = receipts.rows
  const Heading = headingLevel === 1 ? 'h1' : 'h2'

  return (
    <div className={cn('mx-auto flex w-full max-w-3xl flex-col gap-4', !embedded && 'p-4')}>
      <div className="flex items-center justify-between gap-2">
        <Heading className="text-xl font-semibold text-ink">{t('receipts:list.title')}</Heading>
        <Button variant="secondary" onClick={() => setIncludeArchived((v) => !v)}>
          {includeArchived ? t('receipts:list.hideArchived') : t('receipts:list.showArchived')}
        </Button>
      </div>

      {receipts.isLoading ? (
        <div className="flex flex-col gap-2" role="status" aria-label={t('common:loading')}>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : receipts.isError ? (
        <Alert tone="danger">
          <span>{t('common:loadError')}</span>
          <Button variant="ghost" onClick={receipts.retry}>{t('common:retry')}</Button>
        </Alert>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border p-8 text-center">
          <ReceiptIcon className="h-8 w-8 text-ink-subtle" aria-hidden="true" />
          <p className="text-sm text-ink-muted">{t('receipts:list.empty')}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="receipts-list">
          {rows.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setSelected(r.id)}
                className="min-h-touch flex w-full items-center justify-between gap-3 rounded-lg border border-border p-3 text-start hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-ink">{r.merchant || t('receipts:detail.title')}</span>
                  <span className="text-xs text-ink-subtle tabular-nums">{formatIsoDate(r.receipt_date, i18n.language)}{r.is_archived ? ` · ${t('receipts:list.archived')}` : ''}</span>
                </span>
                <span className="shrink-0 text-end tabular-nums">
                  <span className="block text-ink">{formatMoney(r.receipt_total, r.receipt_currency, i18n.language)}</span>
                  {r.account_currency !== r.receipt_currency && (
                    <span className="block text-xs text-ink-subtle">{formatMoney(r.account_charge_amount, r.account_currency, i18n.language)}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {rows.length > 0 && (
        <div className="flex flex-col items-center gap-2">
          <p className="text-xs text-ink-subtle" aria-live="polite">
            {t('receipts:list.loadedCount', { count: receipts.loadedCount })}
          </p>
          {receipts.isNextPageError && <Alert tone="danger">{t('receipts:list.loadMoreError')}</Alert>}
          {receipts.hasNextPage && (
            <Button
              variant="secondary"
              loading={receipts.isFetchingNextPage}
              onClick={receipts.fetchNextPage}
            >
              {receipts.isNextPageError ? t('common:retry') : t('receipts:list.loadMore')}
            </Button>
          )}
        </div>
      )}

      <p className="text-xs text-ink-subtle">
        <Link to="/app/money" className="text-primary hover:underline">{t('receipts:detail.viewTransaction')}</Link>
      </p>

      {selected && <ReceiptDetailModal receiptId={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}
