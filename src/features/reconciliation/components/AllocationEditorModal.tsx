import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'
import { Alert, Button, Input, Modal } from '@/components/ui'
import { formatMoney, fromMinorUnits, normalizeAmountInput, toMinorUnits } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import type { BankStatementLineRow } from '@/lib/supabase/database.types'
import { amountSign } from '../domain/transactionEffect'
import type { MatchCandidate } from '../domain/statementMatchingEngine'
import { absStr, summarizeAllocations } from '../allocationMath'
import { useConfirmAllocations } from '../useReconciliation'

/**
 * Manual many-to-many allocation editor ("Split match"). The user allocates a
 * statement line's amount across several transactions; totals are computed with
 * exact BigInt math and the confirm is disabled while over-allocated. Saving
 * goes through the atomic confirm_statement_allocations RPC.
 */

interface Props {
  open: boolean
  onClose: () => void
  line: BankStatementLineRow
  candidates: MatchCandidate[]
  initialAllocations: { transactionId: string; amount: string }[]
}

export function AllocationEditorModal({ open, onClose, line, candidates, initialAllocations }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const confirmAllocations = useConfirmAllocations()
  const [rows, setRows] = useState(initialAllocations)
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string | null>(null)

  const currency = line.currency
  const lineDelta = String(line.balance_delta)
  const lineSign = amountSign(lineDelta)
  const money = (v: string) => formatMoney(v, currency, i18n.language)
  const day = (v: string) => formatIsoDate(v, i18n.language)

  const candidateById = useMemo(() => new Map(candidates.map((c) => [c.transaction_id, c])), [candidates])

  // Eligible candidates: same account + currency, compatible sign, not already reconciled.
  const eligible = useMemo(
    () =>
      candidates.filter(
        (c) =>
          c.account_id === line.account_id &&
          c.currency === currency &&
          !c.already_reconciled &&
          (lineSign === 0 || amountSign(c.effect) === 0 || amountSign(c.effect) === lineSign),
      ),
    [candidates, line.account_id, currency, lineSign],
  )

  const selectedIds = new Set(rows.map((r) => r.transactionId))
  const q = search.trim().toLowerCase()
  const available = eligible.filter(
    (c) => !selectedIds.has(c.transaction_id) && (q === '' || (c.description ?? '').toLowerCase().includes(q) || (c.merchant ?? '').toLowerCase().includes(q)),
  )

  const summary = useMemo(
    () =>
      summarizeAllocations(
        lineDelta,
        rows.map((r) => ({ transactionId: r.transactionId, amount: r.amount, effect: candidateById.get(r.transactionId)?.effect ?? '0' })),
      ),
    [lineDelta, rows, candidateById],
  )

  const addCandidate = (c: MatchCandidate) => {
    const effAbs = absStr(c.effect)
    const remMinor = toMinorUnits(summary.remaining)
    const def = remMinor > 0n && remMinor < toMinorUnits(effAbs) ? summary.remaining : effAbs
    setRows((prev) => [...prev, { transactionId: c.transaction_id, amount: def }])
  }

  const setAmount = (id: string, value: string) =>
    setRows((prev) => prev.map((r) => (r.transactionId === id ? { ...r, amount: normalizeAmountInput(value) } : r)))
  const removeRow = (id: string) => setRows((prev) => prev.filter((r) => r.transactionId !== id))

  const confirm = async () => {
    setError(null)
    try {
      await confirmAllocations.mutateAsync({
        lineId: line.id,
        allocations: rows.map((r) => ({ transactionId: r.transactionId, allocatedAmount: fromMinorUnits(toMinorUnits(r.amount || '0')) })),
        clientRequestId: crypto.randomUUID(),
      })
      onClose()
    } catch {
      setError(t('reconciliation:split.confirmError'))
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('reconciliation:split.title')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" data-testid="alloc-cancel" onClick={onClose}>{t('reconciliation:split.cancel')}</Button>
          <Button data-testid="alloc-confirm" onClick={confirm} loading={confirmAllocations.isPending} disabled={!summary.valid || confirmAllocations.isPending}>
            {t('reconciliation:split.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{error}</Alert>}

        {/* Totals */}
        <dl className="grid grid-cols-3 gap-2 rounded-md bg-surface-muted p-3 text-sm">
          <div className="flex flex-col"><dt className="text-ink-muted">{t('reconciliation:split.lineTotal')}</dt><dd className="tabular-nums font-medium text-ink">{money(summary.lineAbs)}</dd></div>
          <div className="flex flex-col"><dt className="text-ink-muted">{t('reconciliation:split.allocatedTotal')}</dt><dd className="tabular-nums font-medium text-ink">{money(summary.allocatedTotal)}</dd></div>
          <div className="flex flex-col"><dt className="text-ink-muted">{t('reconciliation:split.remaining')}</dt><dd data-testid="alloc-remaining" className={'tabular-nums font-medium ' + (summary.isOverAllocated ? 'text-danger' : 'text-ink')}>{money(summary.remaining)}</dd></div>
        </dl>

        {summary.isOverAllocated && <div data-testid="alloc-over"><Alert tone="danger">{t('reconciliation:split.overAllocated', { amount: money(summary.overAllocatedBy) })}</Alert></div>}
        {!summary.isComplete && !summary.isOverAllocated && rows.length > 0 && (
          <p className="text-xs text-ink-subtle">{t('reconciliation:split.partialNote')}</p>
        )}

        {/* Selected allocations */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-ink-muted">{t('reconciliation:split.selected')}</span>
          {rows.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('reconciliation:split.empty')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {rows.map((r) => {
                const c = candidateById.get(r.transactionId)
                const over = summary.perTxOver.includes(r.transactionId)
                return (
                  <li key={r.transactionId} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm text-ink">{c?.description || c?.merchant || r.transactionId.slice(0, 8)}</span>
                      <span className="text-xs text-ink-muted">{c?.occurred_at} · {t('reconciliation:split.txEffect')}: {money(c?.effect ?? '0')}</span>
                    </div>
                    <div className="w-28">
                      <Input
                        aria-label={t('reconciliation:split.allocated')}
                        data-testid={`alloc-amount-${r.transactionId}`}
                        inputMode="decimal"
                        value={r.amount}
                        error={over ? t('reconciliation:split.overAllocated', { amount: money(absStr(c?.effect ?? '0')) }) : undefined}
                        onChange={(e) => setAmount(r.transactionId, e.target.value)}
                      />
                    </div>
                    <Button variant="ghost" aria-label={t('reconciliation:split.remove')} data-testid={`alloc-remove-${r.transactionId}`} leadingIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />} onClick={() => removeRow(r.transactionId)}>
                      {t('reconciliation:split.remove')}
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* Available transactions to add */}
        <div className="flex flex-col gap-2">
          <Input label={t('reconciliation:split.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <span className="text-xs font-medium text-ink-muted">{t('reconciliation:split.available')}</span>
          {available.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('reconciliation:split.noResults')}</p>
          ) : (
            <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
              {available.slice(0, 30).map((c) => (
                <li key={c.transaction_id} className="flex items-center justify-between gap-2 rounded-md border border-border/60 p-2">
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-sm text-ink">{c.description || c.merchant || c.transaction_id.slice(0, 8)}</span>
                    <span className="text-xs text-ink-muted">{day(c.occurred_at)} · {money(c.effect)}</span>
                  </div>
                  <Button variant="ghost" data-testid={`alloc-add-${c.transaction_id}`} leadingIcon={<Plus className="h-4 w-4" aria-hidden="true" />} onClick={() => addCandidate(c)}>
                    {t('reconciliation:split.add')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}
