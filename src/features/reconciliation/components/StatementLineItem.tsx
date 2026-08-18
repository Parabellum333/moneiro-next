import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Plus, Split, Undo2, X } from 'lucide-react'
import { Alert, Badge, Button } from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import type { AccountView, CategoryView } from '@/features/finance/model'
import type { BankStatementLineRow, StatementMatchRow } from '@/lib/supabase/database.types'
import type { BadgeTone } from '@/components/ui'
import { suggestMatches } from '../domain/statementMatchingEngine'
import type { MatchCandidate } from '../domain/statementMatchingEngine'
import { describeSign } from '../parsers/normalize'
import { lineToMatchLine } from '../reconMatching'
import { useConfirmAllocations, useConfirmMatch, useProposeMatch, useRestoreLine, useUnconfirmMatch } from '../useReconciliation'
import { CreateFromLineModal } from './CreateFromLineModal'
import { IgnoreLineModal } from './IgnoreLineModal'
import { AllocationEditorModal } from './AllocationEditorModal'

const STATUS_TONE: Record<string, BadgeTone> = {
  unmatched: 'neutral',
  suggested: 'primary',
  matched: 'positive',
  created: 'positive',
  ignored: 'warning',
}

const REASON_KEY = {
  amount_exact: 'reconciliation:detail.reason.amount_exact',
  date_same: 'reconciliation:detail.reason.date_same',
  date_close: 'reconciliation:detail.reason.date_close',
  reference_match: 'reconciliation:detail.reason.reference_match',
  text_similar: 'reconciliation:detail.reason.text_similar',
  already_reconciled: 'reconciliation:detail.reason.already_reconciled',
  created_from_line: 'reconciliation:detail.reason.created_from_line',
} as const

interface Props {
  line: BankStatementLineRow
  account: AccountView | null
  accounts: AccountView[]
  categories: CategoryView[]
  candidates: MatchCandidate[]
  matchesForLine: StatementMatchRow[]
  txLabel: (id: string) => string
  householdId: string
  /** True once the line's reconciliation is completed → read-only. */
  locked?: boolean
}

export function StatementLineItem({ line, account, accounts, categories, candidates, matchesForLine, txLabel, householdId, locked = false }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const propose = useProposeMatch()
  const confirm = useConfirmMatch()
  const unconfirm = useUnconfirmMatch()
  const restore = useRestoreLine()
  const confirmAllocations = useConfirmAllocations()
  const [createOpen, setCreateOpen] = useState(false)
  const [ignoreOpen, setIgnoreOpen] = useState(false)
  const [splitOpen, setSplitOpen] = useState(false)

  const result = suggestMatches(lineToMatchLine(line), candidates)
  const suggestions = result.suggestions.slice(0, 3)
  const confirmedMatches = matchesForLine.filter((m) => m.status === 'confirmed')
  const initialAllocations = confirmedMatches.map((m) => ({ transactionId: m.transaction_id, amount: String(m.allocated_amount) }))
  const isResolved = line.status === 'matched' || line.status === 'created' || line.status === 'ignored'

  const backToSuggestions = () =>
    confirmAllocations.mutate({ lineId: line.id, allocations: [], clientRequestId: crypto.randomUUID() })
  const sign = describeSign(String(line.balance_delta), account?.is_liability ? 'liability' : 'asset')
  const money = formatMoney(String(line.balance_delta), line.currency, i18n.language)

  const onConfirm = async (transactionId: string, allocatedAmount: string, score: number, reasons: string[]) => {
    const matchId = await propose.mutateAsync({
      householdId,
      statementLineId: line.id,
      transactionId,
      accountId: line.account_id,
      allocatedAmount,
      confidence: score,
      reasons,
    })
    await confirm.mutateAsync(matchId)
  }

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-ink">{line.description}</span>
          {/* Gate 9b-b — the booking day, localized. It used to render as the
              stored `YYYY-MM-DD`, which is a storage format, not a date a
              reader recognizes. `formatIsoDate` has no timezone round-trip, so
              the day shown is exactly the day stored. */}
          <span className="text-xs text-ink-muted">
            {formatIsoDate(line.booking_date, i18n.language)}
            {line.merchant ? ` · ${line.merchant}` : ''}
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={'tabular-nums font-semibold ' + (sign.direction === 'in' ? 'text-positive' : 'text-ink')}>{money}</span>
          <Badge tone={STATUS_TONE[line.status] ?? 'neutral'}>
            {t(`reconciliation:detail.status.${line.status}` as 'reconciliation:detail.status.unmatched')}
          </Badge>
        </div>
      </div>

      {/* Confirmed matches / allocations */}
      {confirmedMatches.length > 0 && (
        <div className="flex flex-col gap-2 rounded-md bg-surface-muted p-2 text-sm">
          {confirmedMatches.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-ink">
                {t('reconciliation:detail.matchedTo')}: {txLabel(m.transaction_id)}
                {confirmedMatches.length > 1 && <span className="ms-1 text-xs text-ink-muted">({formatMoney(String(m.allocated_amount), line.currency, i18n.language)})</span>}
              </span>
              {!locked && line.status !== 'created' && (
                <Button variant="ghost" leadingIcon={<Undo2 className="h-4 w-4" aria-hidden="true" />} onClick={() => unconfirm.mutate(m.id)}>
                  {t('reconciliation:detail.unconfirm')}
                </Button>
              )}
            </div>
          ))}
          {locked ? (
            <Alert tone="info">{t('reconciliation:detail.completedReadonly')}</Alert>
          ) : (
            line.status !== 'created' && (
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" leadingIcon={<Split className="h-4 w-4" aria-hidden="true" />} onClick={() => setSplitOpen(true)}>
                  {t('reconciliation:detail.editAllocation')}
                </Button>
                <Button variant="ghost" leadingIcon={<Undo2 className="h-4 w-4" aria-hidden="true" />} onClick={backToSuggestions} loading={confirmAllocations.isPending}>
                  {t('reconciliation:detail.backToSuggestions')}
                </Button>
              </div>
            )
          )}
        </div>
      )}

      {/* Suggestions for still-open lines */}
      {!isResolved && !locked && suggestions.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-ink-muted">{t('reconciliation:detail.suggestions')}</span>
          {suggestions.map((s) => (
            <div key={s.transactionId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 p-2">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-sm text-ink">{txLabel(s.transactionId)}</span>
                <div className="flex flex-wrap gap-1">
                  {s.reasons.map((r) => (
                    <span key={r} className="rounded-full bg-surface-muted px-2 py-0.5 text-xs text-ink-muted">
                      {t(REASON_KEY[r as keyof typeof REASON_KEY] ?? REASON_KEY.text_similar)}
                    </span>
                  ))}
                </div>
              </div>
              <Button
                leadingIcon={<Check className="h-4 w-4" aria-hidden="true" />}
                loading={propose.isPending || confirm.isPending}
                onClick={() => onConfirm(s.transactionId, s.allocatedAmount, s.score, s.reasons)}
              >
                {t('reconciliation:detail.confirm')}
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2">
        {!isResolved && !locked && (
          <>
            <Button variant="secondary" leadingIcon={<Plus className="h-4 w-4" aria-hidden="true" />} onClick={() => setCreateOpen(true)}>
              {t('reconciliation:detail.create')}
            </Button>
            <Button variant="secondary" leadingIcon={<Split className="h-4 w-4" aria-hidden="true" />} onClick={() => setSplitOpen(true)}>
              {t('reconciliation:detail.split')}
            </Button>
            <Button variant="ghost" leadingIcon={<X className="h-4 w-4" aria-hidden="true" />} onClick={() => setIgnoreOpen(true)}>
              {t('reconciliation:detail.ignore')}
            </Button>
          </>
        )}
        {line.status === 'ignored' && !locked && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            {line.ignored_reason && <span className="text-xs text-ink-muted">{t('reconciliation:detail.ignoredReason')}: {line.ignored_reason}</span>}
            <Button variant="ghost" leadingIcon={<Undo2 className="h-4 w-4" aria-hidden="true" />} onClick={() => restore.mutate(line.id)}>
              {t('reconciliation:detail.restore')}
            </Button>
          </div>
        )}
      </div>

      {/* Gate 9b-b.1 — mounted only while open.
          These three were mounted for EVERY row, so a statement rendered three
          modal trees per line — and `CreateFromLineModal` pulls in the whole
          account wizard. At the real read cap (500 rows) that is 1 500 extra
          component trees, and the page took ~3s to reach its heading on a
          phone. Each modal is already fully controlled by `open`, so gating the
          mount changes nothing a user can observe except the wait. */}
      {splitOpen && (
        <AllocationEditorModal
          open
          onClose={() => setSplitOpen(false)}
          line={line}
          candidates={candidates}
          initialAllocations={initialAllocations}
        />
      )}

      {createOpen && (
        <CreateFromLineModal
          open
          onClose={() => setCreateOpen(false)}
          line={line}
          account={account}
          accounts={accounts}
          categories={categories}
        />
      )}
      {ignoreOpen && <IgnoreLineModal open onClose={() => setIgnoreOpen(false)} lineId={line.id} />}
    </li>
  )
}
