import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Alert, Button, Input, Modal, Select, Skeleton } from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import { categoryLabel } from '@/features/finance/model'
import { useCategories, useHouseholdRole } from '@/features/finance/useFinance'
import { formatIsoDate } from '@/i18n/format'
import { tk } from '@/i18n/tk'
import { useArchiveReceipt, useReceipt, useReceiptAudit, useReceiptItems, useRestoreReceipt, useUpdateReceiptExpense } from './useReceiptTransactions'
import type { ReceiptItemDraft } from './receiptModel'

/**
 * Etapa 4C — a saved receipt's detail: merchant, dates, totals, the amount
 * charged, the rate + provenance, its line items and audit trail, a link to the
 * transaction, plus controlled edit / archive / restore. The photo was never
 * kept — only this confirmed data.
 */
export function ReceiptDetailModal({ receiptId, onClose }: { receiptId: string; onClose: () => void }) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'receipts'])
  const receipt = useReceipt(receiptId)
  const items = useReceiptItems(receipt.data ? receiptId : null)
  const audit = useReceiptAudit(receipt.data ? receiptId : null)
  const categories = useCategories()
  const role = useHouseholdRole()
  const update = useUpdateReceiptExpense()
  const archive = useArchiveReceipt()
  const restore = useRestoreReceipt()

  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<null | {
    merchant: string; date: string; note: string; status: 'pending' | 'cleared'; categoryId: string
    subtotal: string; tax: string; discount: string; tip: string; items: ReceiptItemDraft[]
  }>(null)
  const [error, setError] = useState<string | null>(null)

  const r = receipt.data
  const canWrite = role.data === 'owner' || role.data === 'admin' || role.data === 'member'
  const writeContextReady = canWrite && Boolean(r?.txn)
  useEffect(() => {
    if (editing && r) {
      setForm({
        merchant: r.merchant ?? '',
        date: r.receipt_date,
        note: r.txn?.description ?? '',
        status: r.txn?.status ?? 'cleared',
        categoryId: r.txn?.category_id ?? '',
        subtotal: r.subtotal ?? '',
        tax: r.tax ?? '',
        discount: r.discount ?? '',
        tip: r.tip ?? '',
        items: (items.data ?? []).map((i) => ({ description: i.description, quantity: i.quantity ?? '', unitPrice: i.unit_price ?? '', lineTotal: i.line_total ?? '' })),
      })
    }
    if (!editing) setForm(null)
  }, [editing, r, items.data])

  const money = (v: string | null, c: string) => formatMoney(v ?? '0', c, i18n.language)

  async function saveEdit() {
    if (!form || !r) return
    setError(null)
    try {
      await update.mutateAsync({
        receiptId,
        categoryId: form.categoryId || null,
        status: form.status,
        note: form.note || null,
        merchant: form.merchant || null,
        description: r.description,
        receiptDate: form.date,
        subtotal: form.subtotal || null,
        tax: form.tax || null,
        discount: form.discount || null,
        tip: form.tip || null,
        items: form.items,
      })
      setEditing(false)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg.includes('reconciled') ? t('receipts:detail.reconciledLocked') : t('common:saveError'))
    }
  }

  const categoryOptions = [
    { value: '', label: t('money:txn.noCategory') },
    ...(categories.data ?? []).filter((c) => c.kind === 'expense' && !c.is_archived).map((c) => ({ value: c.id, label: categoryLabel(c, (k) => tk(t, k)) })),
  ]

  const footer = editing ? (
    <>
      <Button variant="secondary" onClick={() => setEditing(false)}>{t('common:cancel')}</Button>
      <Button onClick={saveEdit} loading={update.isPending} disabled={items.isError || categories.isError} data-testid="receipt-edit-save">{t('common:save')}</Button>
    </>
  ) : (
    <>
      <Button variant="secondary" onClick={onClose}>{t('common:close')}</Button>
      {r && writeContextReady && !r.is_archived && !items.isLoading && !items.isError && <Button variant="secondary" onClick={() => setEditing(true)} data-testid="receipt-edit">{t('receipts:detail.edit')}</Button>}
      {r && writeContextReady && !r.is_archived && <Button variant="danger" onClick={() => archive.mutate(receiptId)} loading={archive.isPending} data-testid="receipt-archive">{t('receipts:detail.archive')}</Button>}
      {r && writeContextReady && r.is_archived && <Button onClick={() => restore.mutate(receiptId)} loading={restore.isPending} data-testid="receipt-restore">{t('receipts:detail.restore')}</Button>}
    </>
  )

  return (
    <Modal open onClose={onClose} title={t('receipts:detail.title')} closeLabel={t('common:close')} footer={footer}>
      <div className="flex flex-col gap-4">
        <Alert tone="info">{t('receipts:detail.photoNotKept')}</Alert>
        {(archive.isError || restore.isError) && <Alert tone="danger">{t('common:saveError')}</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}

        {receipt.isLoading ? (
          <div className="flex flex-col gap-2" aria-label={t('common:loading')}>
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : receipt.isError ? (
          <Alert tone="danger">
            <span>{t('receipts:detail.loadError')}</span>
            <Button variant="ghost" onClick={() => { void receipt.refetch() }}>{t('common:retry')}</Button>
          </Alert>
        ) : !r ? (
          <Alert tone="warning">{t('receipts:detail.notFound')}</Alert>
        ) : editing && form ? (
          <div className="flex flex-col gap-3" data-testid="receipt-edit-form">
            {categories.isError && <Alert tone="danger">{t('receipts:detail.categoriesError')}</Alert>}
            <Input label={t('receipts:review.merchant')} value={form.merchant} onChange={(e) => setForm({ ...form, merchant: e.target.value })} />
            <Input label={t('receipts:review.date')} type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            <Select label={t('receipts:review.category')} options={categoryOptions} value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} />
            <Select label={t('money:txn.status')} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as 'pending' | 'cleared' })} options={[{ value: 'cleared', label: t('money:txn.cleared') }, { value: 'pending', label: t('money:txn.pending') }]} />
            <Input label={t('receipts:review.note')} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <Input label={t('receipts:review.subtotal')} inputMode="decimal" value={form.subtotal} onChange={(e) => setForm({ ...form, subtotal: e.target.value })} />
              <Input label={t('receipts:review.tax')} inputMode="decimal" value={form.tax} onChange={(e) => setForm({ ...form, tax: e.target.value })} />
              <Input label={t('receipts:review.discount')} inputMode="decimal" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} />
              <Input label={t('receipts:review.tip')} inputMode="decimal" value={form.tip} onChange={(e) => setForm({ ...form, tip: e.target.value })} />
            </div>
          </div>
        ) : (
          <>
            {r.is_archived && <Alert tone="warning">{t('receipts:detail.archivedBadge')}</Alert>}
            {!r.txn && <Alert tone="danger">{t('receipts:detail.transactionUnavailable')}</Alert>}
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-ink-muted">{t('receipts:detail.merchant')}</dt>
              <dd className="text-end text-ink">{r.merchant || '—'}</dd>
              <dt className="text-ink-muted">{t('receipts:detail.date')}</dt>
              <dd className="text-end tabular-nums text-ink">{formatIsoDate(r.receipt_date, i18n.language)}</dd>
              <dt className="text-ink-muted">{t('receipts:detail.receiptTotal')}</dt>
              <dd className="text-end tabular-nums text-ink" data-testid="detail-total">{money(r.receipt_total, r.receipt_currency)}</dd>
              <dt className="text-ink-muted">{t('receipts:detail.charged')}</dt>
              <dd className="text-end tabular-nums text-ink" data-testid="detail-charged">{money(r.account_charge_amount, r.account_currency)}</dd>
              {r.receipt_exchange_rate_origin && r.receipt_exchange_rate_origin !== 'IDENTITY' && (
                <>
                  <dt className="text-ink-muted">{t('receipts:detail.rate')}</dt>
                  <dd className="text-end tabular-nums text-ink">1 {r.receipt_currency} = {r.receipt_exchange_rate} {r.account_currency}</dd>
                  <dt className="text-ink-muted">{t('receipts:detail.source')}</dt>
                  <dd className="text-end text-ink">{t(`money:fx.sources.${r.receipt_exchange_rate_origin}` as 'money:fx.sources.ECB')}</dd>
                </>
              )}
            </dl>

            {items.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : items.isError ? (
              <Alert tone="danger">
                <span>{t('receipts:detail.itemsError')}</span>
                <Button variant="ghost" onClick={() => { void items.refetch() }}>{t('common:retry')}</Button>
              </Alert>
            ) : (items.data?.length ?? 0) > 0 ? (
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium text-ink">{t('receipts:detail.items')}</span>
                <ul className="flex flex-col gap-1 text-sm">
                  {items.data!.map((it) => (
                    <li key={it.id} className="flex justify-between gap-2">
                      <span className="truncate text-ink">{it.description}</span>
                      <span className="shrink-0 tabular-nums text-ink-muted">{it.line_total ? money(it.line_total, r.receipt_currency) : ''}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-ink-subtle">{t('receipts:detail.noItems')}</p>
            )}

            <Link to="/app/money" className="text-sm text-primary hover:underline" data-testid="receipt-txn-link">{t('receipts:detail.viewTransaction')}</Link>

            {audit.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : audit.isError ? (
              <Alert tone="danger">
                <span>{t('receipts:detail.auditError')}</span>
                <Button variant="ghost" onClick={audit.retry}>{t('common:retry')}</Button>
              </Alert>
            ) : audit.rows.length > 0 ? (
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium text-ink">{t('receipts:detail.audit')}</span>
                <ul className="flex flex-col gap-1 text-xs text-ink-subtle">
                  {audit.rows.map((e) => (
                    <li key={e.id} className="flex justify-between gap-2">
                      <span>{t(`receipts:detail.events.${e.event_type}` as 'receipts:detail.events.created')}</span>
                      <span className="tabular-nums">{formatIsoDate(e.created_at.slice(0, 10), i18n.language)}</span>
                    </li>
                  ))}
                </ul>
                {audit.isNextPageError && <Alert tone="danger">{t('receipts:detail.auditMoreError')}</Alert>}
                {audit.hasNextPage && (
                  <Button variant="secondary" loading={audit.isFetchingNextPage} onClick={audit.fetchNextPage}>
                    {audit.isNextPageError ? t('common:retry') : t('receipts:detail.loadMoreHistory')}
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-sm text-ink-subtle">{t('receipts:detail.noAudit')}</p>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
