import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Badge, Button, Checkbox, Modal, Select } from '@/components/ui'
import { formatIsoDate } from '@/i18n/format'
import { tk } from '@/i18n/tk'
import { formatMoney } from '../money'
import { categoryLabel } from '../model'
import type { CategoryView } from '../model'
import { bulkCategoryKind, categoriesForKind } from '../reviewInbox'
import type { ReviewItem } from '../reviewInbox'

type Pending = { action: 'mark' } | { action: 'category'; categoryId: string } | null

export interface ReviewInboxModalProps {
  open: boolean
  onClose: () => void
  items: ReviewItem[]
  categories: CategoryView[]
  language: string
  canWrite: boolean
  onMarkReviewed: (ids: string[]) => Promise<unknown>
  onSetCategory: (ids: string[], categoryId: string) => Promise<unknown>
  /** A refusal from the database, as a translation key. */
  errorKey?: string | null
  busy?: boolean
}

/**
 * Track C, CI-C5 — the "To review" inbox. Pick transactions, then mark them
 * reviewed or give them one category. Every bulk write goes through an
 * explicit confirmation step that says how many rows it touches.
 */
export function ReviewInboxModal({
  open,
  onClose,
  items,
  categories,
  language,
  canWrite,
  onMarkReviewed,
  onSetCategory,
  errorKey = null,
  busy = false,
}: ReviewInboxModalProps) {
  const { t } = useTranslation(['common', 'money'])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [categoryId, setCategoryId] = useState('')
  const [pending, setPending] = useState<Pending>(null)

  // Only ids still in the inbox count as selected.
  const visibleIds = useMemo(() => items.map((i) => i.transaction.id), [items])
  const selectedIds = visibleIds.filter((id) => selected.has(id))
  const selectedTxns = items.filter((i) => selected.has(i.transaction.id)).map((i) => i.transaction)
  const kind = bulkCategoryKind(selectedTxns)
  const pickable = kind ? categoriesForKind(categories, kind) : []
  const allSelected = visibleIds.length > 0 && selectedIds.length === visibleIds.length
  const count = selectedIds.length

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const confirm = async () => {
    if (!pending) return
    try {
      if (pending.action === 'mark') await onMarkReviewed(selectedIds)
      else await onSetCategory(selectedIds, pending.categoryId)
      setSelected(new Set())
      setCategoryId('')
      setPending(null)
    } catch {
      // The caller surfaces the error through `errorKey`; stay on the step.
    }
  }

  const categoryName = (id: string) => {
    const c = categories.find((x) => x.id === id)
    return c ? categoryLabel(c, (k) => tk(t, k)) : ''
  }

  const reasonLabel = (reason: ReviewItem['reasons'][number]) =>
    reason === 'imported'
      ? t('money:review.reason.imported')
      : reason === 'receipt'
        ? t('money:review.reason.receipt')
        : t('money:review.reason.uncategorized')

  return (
    <Modal open={open} onClose={onClose} title={t('money:review.title')} closeLabel={t('common:close')}>
      <div className="flex flex-col gap-4" data-review-inbox={String(items.length)}>
        <p className="text-sm text-ink-muted">{t('money:review.intro')}</p>
        {errorKey && <Alert tone="danger">{tk(t, errorKey)}</Alert>}

        {items.length === 0 ? (
          <Alert tone="positive">{t('money:review.empty')}</Alert>
        ) : pending ? (
          <div className="flex flex-col gap-3" data-review-step="confirm">
            <Alert tone="warning">
              {pending.action === 'mark'
                ? t('money:review.confirmMark', { count })
                : t('money:review.confirmCategory', {
                    count,
                    category: categoryName(pending.categoryId),
                  })}
            </Alert>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void confirm()} loading={busy} disabled={busy}>
                {t('money:review.confirm')}
              </Button>
              <Button variant="secondary" onClick={() => setPending(null)} disabled={busy}>
                {t('money:review.back')}
              </Button>
            </div>
          </div>
        ) : (
          <>
            {canWrite && (
              <Checkbox
                label={t('money:review.selectAll', { count: visibleIds.length })}
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(visibleIds))}
              />
            )}
            <ul className="flex flex-col divide-y divide-border">
              {items.map(({ transaction: txn, reasons }) => {
                const name = txn.merchant || txn.description || t('money:review.noName')
                const line = `${name} · ${formatMoney(txn.amount, txn.currency, language)} · ${formatIsoDate(txn.occurred_at.slice(0, 10), language)}`
                return (
                  <li key={txn.id} className="flex flex-col gap-1 py-2" data-review-item={txn.id}>
                    {canWrite ? (
                      <Checkbox label={line} checked={selected.has(txn.id)} onChange={() => toggle(txn.id)} />
                    ) : (
                      <p className="text-base text-ink">{line}</p>
                    )}
                    <div className="flex flex-wrap gap-1 ps-9">
                      {reasons.map((r) => (
                        <Badge key={r} tone={r === 'uncategorized' ? 'warning' : 'neutral'}>
                          {reasonLabel(r)}
                        </Badge>
                      ))}
                    </div>
                  </li>
                )
              })}
            </ul>

            {canWrite && (
              <div className="flex flex-col gap-3 border-t border-border pt-3">
                <Button
                  variant="secondary"
                  disabled={count === 0}
                  onClick={() => setPending({ action: 'mark' })}
                >
                  {t('money:review.markReviewed', { count })}
                </Button>
                <Select
                  label={t('money:review.bulkCategory')}
                  hint={t('money:review.bulkCategoryHint')}
                  disabled={!kind}
                  value={kind ? categoryId : ''}
                  onChange={(e) => setCategoryId(e.target.value)}
                  options={[
                    { value: '', label: t('money:review.chooseCategory') },
                    ...pickable.map((c) => ({ value: c.id, label: categoryName(c.id) })),
                  ]}
                />
                <Button
                  variant="secondary"
                  disabled={!kind || categoryId === '' || count === 0}
                  onClick={() => setPending({ action: 'category', categoryId })}
                >
                  {t('money:review.applyCategory')}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
