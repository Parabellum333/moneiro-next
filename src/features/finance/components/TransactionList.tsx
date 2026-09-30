import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Archive, Pencil, RotateCcw } from 'lucide-react'
import type { TFunction } from 'i18next'
import { Card, ConfirmDialog, IconButton, useToast } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '../money'
import { categoryLabel } from '../model'
import { CategoryIcon } from './CategoryIcon'
import { categoryPathLabel } from '../tags'
import type { AccountView, CategoryView, TransactionView } from '../model'
import { useArchiveTransaction, useRestoreTransaction } from '../useFinance'
import { errorKeyFor } from '../writeErrors'
import { TransactionFormModal } from './TransactionFormModal'
import { TransferFormModal } from './TransferFormModal'

/**
 * Micro-etapa 5B.1 (F-01) — the transaction list with per-row Edit and Archive.
 *
 * Archiving is a SOFT archive: the row is kept for history and audit, it simply
 * stops counting. The database is the authority on what may be changed — a
 * completed reconciliation, or a transaction owned by a receipt, a debt
 * payment, an interest event or a paid bill, is refused there — so this list
 * never pre-judges: it attempts the write and translates the refusal.
 */
interface Props {
  transactions: TransactionView[]
  accounts: AccountView[]
  categories: CategoryView[]
  language: string
  /** Track C, CI-C2 — tags per transaction id, when the container loaded them. */
  tagsById?: ReadonlyMap<string, string[]>
}

export function TransactionList({
  transactions,
  accounts,
  categories,
  language,
  tagsById,
}: Props) {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'money',
  ])
  const { toast } = useToast()
  const archive = useArchiveTransaction()
  const restore = useRestoreTransaction()
  const [editing, setEditing] = useState<TransactionView | null>(null)
  const [changing, setChanging] = useState<TransactionView | null>(null)
  const [lifecycleError, setLifecycleError] = useState<string | null>(null)

  const closeLifecycle = () => {
    setChanging(null)
    setLifecycleError(null)
  }

  const confirmLifecycle = () => {
    if (!changing) return
    setLifecycleError(null)
    const mutation = changing.is_archived ? restore : archive
    mutation.mutate(changing.id, {
      onSuccess: () => {
        toast({
          message: t(
            changing.is_archived ? 'money:txn.restored' : 'money:txn.archived',
          ),
          tone: 'positive',
        })
        closeLifecycle()
      },
      onError: (e) => setLifecycleError(errorKeyFor(e)),
    })
  }

  return (
    <>
      <Card elevation="plain" padded={false}>
        <ul className="divide-y divide-border">
          {transactions.map((txn) => {
            const category = categories.find((c) => c.id === txn.category_id)
            const title =
              txn.merchant || txn.description || labelForType(txn.type, t) || '—'
            return (
              <li
                key={txn.id}
                // Gate 9b-e-e-b — a stable row identity for the paginated
                // capture run and its duplicate check. No behaviour, no styling.
                data-txn-row={txn.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {/* Track C, CI-C10 — decorative; the category name stays in the meta line. */}
                  {category && <CategoryIcon category={category} />}
                  <div className="flex min-w-0 flex-col">
                    {/* Only the free-text title may be cut; `title` keeps the
                      full value reachable (tooltip + accessible name). */}
                    <span className="truncate text-base text-ink" title={title}>
                      {title}
                    </span>
                    {/* Gate 8a.1 — the category and the localized date must stay
                      fully readable at 320px, so this line wraps instead of
                      truncating; the amount column below narrows on phones to
                      give it the width to do so. */}
                    <span
                      className="text-sm text-ink-muted"
                      data-testid={`txn-meta-${txn.id}`}
                    >
                      {category
                        ? `${categoryPathLabel(category, categories, (c) => categoryLabel(c, (k) => tk(t, k)))} · `
                        : ''}
                      {formatIsoDate(txn.occurred_at, language)}
                    </span>
                    {(tagsById?.get(txn.id) ?? []).length > 0 && (
                      <span
                        className="flex flex-wrap gap-1"
                        data-testid={`txn-tags-${txn.id}`}
                      >
                        {tagsById!.get(txn.id)!.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-surface-muted px-2 text-xs text-ink-muted"
                          >
                            #{tag}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                </div>
                {/* Phones stack the amount above the row actions (so neither
                    the amount nor its currency is ever clipped, and the text
                    column keeps most of the width); from `sm` up this is the
                    unchanged single-line arrangement. */}
                <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-1">
                  <span
                    className={amountClass(txn.type)}
                    data-testid={`txn-amount-${txn.id}`}
                  >
                    {sign(txn.type)}
                    {formatMoney(txn.amount, txn.currency, language)}
                  </span>
                  <div
                    className="flex items-center"
                    role="group"
                    aria-label={t('money:txn.actions')}
                  >
                    {!txn.is_archived && (
                      <IconButton
                        label={t('money:txn.edit')}
                        icon={<Pencil className="h-5 w-5" />}
                        onClick={() => setEditing(txn)}
                        data-testid={`txn-edit-${txn.id}`}
                      />
                    )}
                    <IconButton
                      label={t(
                        txn.is_archived ? 'money:txn.restore' : 'money:txn.archive',
                      )}
                      icon={
                        txn.is_archived ? (
                          <RotateCcw className="h-5 w-5" />
                        ) : (
                          <Archive className="h-5 w-5" />
                        )
                      }
                      onClick={() => setChanging(txn)}
                      data-testid={`txn-${txn.is_archived ? 'restore' : 'archive'}-${txn.id}`}
                    />
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      </Card>

      {/* Income/expense and transfers each reuse their own form in edit mode, so
          a transfer's two legs are always saved together. */}
      {editing && editing.type !== 'transfer' && (
        <TransactionFormModal
          open
          onClose={() => setEditing(null)}
          accounts={accounts}
          categories={categories}
          txn={editing}
        />
      )}
      {editing && editing.type === 'transfer' && (
        <TransferFormModal
          open
          onClose={() => setEditing(null)}
          accounts={accounts}
          txn={editing}
        />
      )}

      <ConfirmDialog
        open={changing !== null}
        onClose={closeLifecycle}
        onConfirm={confirmLifecycle}
        title={t(
          changing?.is_archived
            ? 'money:txn.restoreTitle'
            : 'money:txn.archiveTitle',
        )}
        body={t(
          changing?.is_archived
            ? 'money:txn.restoreConfirm'
            : 'money:txn.archiveConfirm',
        )}
        confirmLabel={t(
          changing?.is_archived ? 'money:txn.restore' : 'money:txn.archive',
        )}
        cancelLabel={t('common:cancel')}
        closeLabel={t('common:close')}
        pending={archive.isPending || restore.isPending}
        error={lifecycleError ? tk(t, lifecycleError) : null}
      />
    </>
  )
}

function labelForType(type: string, t: TFunction): string {
  if (type === 'income') return tk(t, 'money:txn.income')
  if (type === 'expense') return tk(t, 'money:txn.expense')
  if (type === 'transfer') return tk(t, 'money:transfer.title')
  return ''
}

function sign(type: string): string {
  if (type === 'income') return '+'
  if (type === 'expense') return '−'
  return ''
}

function amountClass(type: string): string {
  if (type === 'income') return 'shrink-0 text-base font-semibold text-positive'
  if (type === 'expense') return 'shrink-0 text-base font-semibold text-ink'
  return 'shrink-0 text-base font-semibold text-ink-muted'
}
