import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Modal, Select } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney, toMinorUnits } from '@/features/finance/money'
import { categoryLabel } from '@/features/finance/model'
import type { AccountView, CategoryView } from '@/features/finance/model'
import type { BankStatementLineRow } from '@/lib/supabase/database.types'
import { useCreateTransactionFromLine } from '../useReconciliation'

/**
 * Creates a transaction from a statement line via the RPC. Amount, date and
 * account come from the line (read-only); the user only picks the type (limited
 * by the line's sign — a card payment is never offered as income), a category,
 * or the paired account for a transfer.
 */

interface Props {
  open: boolean
  onClose: () => void
  line: BankStatementLineRow
  account: AccountView | null
  accounts: AccountView[]
  categories: CategoryView[]
}

type TxType = 'income' | 'expense' | 'transfer'

export function CreateFromLineModal({ open, onClose, line, account, accounts, categories }: Props) {
  const { t, i18n } = useTranslation()
  const create = useCreateTransactionFromLine()

  const deltaMinor = toMinorUnits(String(line.balance_delta))
  const allowed: TxType[] = deltaMinor > 0n ? ['income', 'transfer'] : deltaMinor < 0n ? ['expense', 'transfer'] : []
  const [type, setType] = useState<TxType>(allowed[0] ?? 'expense')
  const [categoryId, setCategoryId] = useState('')
  const [sourceAccountId, setSourceAccountId] = useState('')
  const [error, setError] = useState<string | null>(null)

  const categoryOptions = useMemo(() => {
    const kind = type === 'income' ? 'income' : 'expense'
    return [
      { value: '', label: t('reconciliation.create.noCategory') },
      ...categories
        .filter((c) => c.kind === kind && !c.is_archived)
        .map((c) => ({ value: c.id, label: categoryLabel(c, (k) => tk(t, k)) })),
    ]
  }, [categories, type, t])

  const otherAccounts = accounts.filter((a) => a.id !== line.account_id && !a.is_archived)
  const money = formatMoney(String(line.balance_delta), line.currency, i18n.language)

  const submit = async () => {
    setError(null)
    if (type === 'transfer' && !sourceAccountId) {
      setError(t('reconciliation.create.transferHint'))
      return
    }
    try {
      await create.mutateAsync({
        lineId: line.id,
        type,
        categoryId: type === 'transfer' ? null : categoryId || null,
        sourceAccountId: type === 'transfer' ? sourceAccountId : null,
      })
      onClose()
    } catch {
      setError(t('reconciliation.errors.generic'))
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('reconciliation.create.title')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={submit} loading={create.isPending} disabled={allowed.length === 0}>
            {t('reconciliation.create.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{error}</Alert>}

        {/* Read-only line facts */}
        <dl className="grid grid-cols-2 gap-2 rounded-md bg-surface-muted p-3 text-sm">
          <dt className="text-ink-muted">{t('reconciliation.create.amount')}</dt>
          <dd className="text-right tabular-nums text-ink">{money}</dd>
          <dt className="text-ink-muted">{t('reconciliation.create.date')}</dt>
          <dd className="text-right tabular-nums text-ink">{line.booking_date}</dd>
          <dt className="text-ink-muted">{t('reconciliation.create.account')}</dt>
          <dd className="text-right text-ink">{account?.name ?? '—'}</dd>
        </dl>

        <Select
          label={t('reconciliation.create.type')}
          value={type}
          onChange={(e) => setType(e.target.value as TxType)}
          options={allowed.map((ty) => ({ value: ty, label: t(`reconciliation.create.${ty}` as 'reconciliation.create.income') }))}
        />

        {type === 'transfer' ? (
          <Select
            label={t('reconciliation.create.sourceAccount')}
            value={sourceAccountId}
            onChange={(e) => setSourceAccountId(e.target.value)}
            placeholder={t('reconciliation.create.sourceAccount')}
            options={otherAccounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))}
            hint={t('reconciliation.create.transferHint')}
          />
        ) : (
          <Select
            label={t('reconciliation.create.category')}
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            options={categoryOptions}
          />
        )}

        <p className="text-xs text-ink-subtle">{t('reconciliation.create.hint')}</p>
      </div>
    </Modal>
  )
}
