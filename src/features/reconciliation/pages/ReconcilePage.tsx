import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

/** A `t` bound to this page's namespaces — helpers receive it from the component. */
type RecT = TFunction<['common', 'navigation', 'errors', 'accessibility', 'reconciliation']>
import { CheckCircle2, RotateCcw, Scale } from 'lucide-react'
import { Alert, BackLink, Button, Card, Input, Skeleton } from '@/components/ui'
import { useAccounts } from '@/features/finance/useFinance'
import { formatMoney } from '@/features/finance/money'
import { formatDate } from '@/i18n/format'
import {
  useCompleteReconciliation,
  useCreateReconciliation,
  useReconciliationAudit,
  useReconciliations,
  useReopenReconciliation,
  useStatementImports,
  useStatementLines,
  useStatementMatches,
  useTransactionEffects,
} from '../useReconciliation'
import { computeLiveReconciliation } from '../reconLiveMath'
import { anyTruncated } from '../queryScope'
import type { ReconciliationResult } from './../domain/reconciliationMath'
import type { ReconciliationAuditRow } from '@/lib/supabase/database.types'
import { AdjustmentModal } from '../components/AdjustmentModal'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'

export function ReconcilePage() {
  const { accountId } = useParams()
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const [params] = useSearchParams()
  const accounts = useAccounts()

  // Gate 9b-a — every read here is scoped to the account being reconciled; the
  // audit trail is scoped further, to this account's own reconciliations.
  const reconciliations = useReconciliations(accountId)
  const matches = useStatementMatches(accountId)
  const effects = useTransactionEffects(accountId)
  const imports = useStatementImports(accountId)
  const createRecon = useCreateReconciliation()
  const complete = useCompleteReconciliation()
  const reopen = useReopenReconciliation()
  const planLimitGate = usePlanLimitGate()

  const [adjustOpen, setAdjustOpen] = useState(false)
  const [finalizeError, setFinalizeError] = useState<string | null>(null)

  const account = (accounts.data ?? []).find((a) => a.id === accountId) ?? null
  // Already restricted to this account by the query.
  const accountRecons = useMemo(() => reconciliations.data?.rows ?? [], [reconciliations.data])
  const current = accountRecons.find((r) => r.status === 'draft' || r.status === 'reopened') ?? null
  const latestCompleted = accountRecons.find((r) => r.status === 'completed') ?? null

  // Lines feed the summary only through the current reconciliation's import:
  // `computeLiveReconciliation` consults them solely inside its `importId != null`
  // branch. Scoping to that import is therefore exactly what the math reads —
  // and it is what keeps the unresolved-row count inside one statement.
  const lines = useStatementLines({ importId: current?.import_id ?? undefined, accountId })
  const reconIds = useMemo(() => accountRecons.map((r) => r.id), [accountRecons])
  const audit = useReconciliationAudit(reconIds)

  const money = (v: string) => formatMoney(v, account?.currency ?? 'RON', i18n.language)

  const summary = useMemo(() => {
    if (!current) return null
    return computeLiveReconciliation(
      current,
      matches.data?.rows ?? [],
      effects.data?.rows ?? [],
      lines.data?.rows ?? [],
    )
  }, [current, matches.data, effects.data, lines.data])

  // The summary is derived from capped sets. If any of them hit its cap the
  // figures below can be incomplete, and saying so is mandatory: the server
  // recomputes and re-checks everything on finalize, so this warns without
  // blocking a legitimate finalization.
  const summaryPartial = anyTruncated(matches.data, effects.data, lines.data)

  if (accounts.isLoading || reconciliations.isLoading) return <Skeleton className="h-64 w-full" />
  if (!account) return <Alert tone="warning">{t('reconciliation:reconcile.none')}</Alert>

  const finalize = async () => {
    if (!current) return
    setFinalizeError(null)
    try {
      await complete.mutateAsync(current.id)
    } catch (e) {
      // No client-side pre-check for statement imports (6A.3b) — the "successful
      // uses per month" quota can't be reliably counted from already-fetched
      // data, so the server's rejection is the only signal. Only fall back to
      // the generic message when it's NOT the entitlement limit.
      if (planLimitGate.handleError(e)) return
      setFinalizeError(t('reconciliation:reconcile.cannotFinalize'))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <BackLink to={`/app/money/${account.id}`}>{t('reconciliation:actions.back')}</BackLink>

      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{t('reconciliation:reconcile.title')}</h1>
        <p className="text-sm text-ink-muted">{account.name} · {t('reconciliation:explain')}</p>
      </header>

      {current && summary ? (
        <>
          {summaryPartial && <Alert tone="warning">{t('reconciliation:bounded.summary')}</Alert>}

          <SummaryCard
            opening={String(current.statement_opening_balance)}
            closing={String(current.statement_closing_balance)}
            summary={summary}
            money={money}
            t={t}
          />

          {finalizeError && <Alert tone="danger">{finalizeError}</Alert>}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              leadingIcon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
              onClick={finalize}
              loading={complete.isPending}
              disabled={!summary.canComplete}
            >
              {t('reconciliation:reconcile.finalize')}
            </Button>
            <Button variant="secondary" onClick={() => setAdjustOpen(true)}>
              {t('reconciliation:reconcile.addAdjustment')}
            </Button>
            {current.import_id && (
              <Link
                to={`/app/money/statements/${current.import_id}`}
                className="inline-flex min-h-touch items-center rounded-md px-3 text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {t('reconciliation:commit.viewImport')}
              </Link>
            )}
          </div>

          {!summary.canComplete && <p className="text-xs text-ink-subtle">{t('reconciliation:reconcile.cannotFinalize')}</p>}

          <AdjustmentModal
            open={adjustOpen}
            onClose={() => setAdjustOpen(false)}
            reconciliationId={current.id}
            suggestedAmount={summary.difference}
          />
        </>
      ) : (
        <StartReconciliation
          accountCurrency={account.currency}
          preselectedImportId={params.get('import')}
          imports={imports.data?.rows ?? []}
          onCreate={(input) => createRecon.mutate({ accountId: account.id, ...input })}
          creating={createRecon.isPending}
        />
      )}

      {!current && latestCompleted && (
        <Card elevation="plain" className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-col">
            <span className="text-sm font-medium text-ink">{t('reconciliation:reconcile.current')}</span>
            <span className="text-xs text-ink-muted">
              {formatDate(new Date(latestCompleted.completed_at ?? latestCompleted.created_at), i18n.language)} · {money(String(latestCompleted.statement_closing_balance))}
            </span>
          </div>
          <Button variant="secondary" leadingIcon={<RotateCcw className="h-5 w-5" aria-hidden="true" />} onClick={() => reopen.mutate(latestCompleted.id)} loading={reopen.isPending}>
            {t('reconciliation:reconcile.reopen')}
          </Button>
        </Card>
      )}
      {!current && latestCompleted && <p className="text-xs text-ink-subtle">{t('reconciliation:reconcile.reopenHint')}</p>}

      {imports.data?.isTruncated && (
        <Alert tone="info">{t('reconciliation:bounded.imports', { count: imports.data.limit })}</Alert>
      )}

      <HistorySection audit={audit.data?.rows ?? []} />

      {planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </div>
  )
}

function SummaryCard({
  opening,
  closing,
  summary,
  money,
  t,
}: {
  opening: string
  closing: string
  summary: ReconciliationResult
  money: (v: string) => string
  t: RecT
}) {
  const balanced = summary.canComplete
  return (
    <Card elevation="plain" className={'flex flex-col gap-3 border p-4 ' + (balanced ? 'border-positive/40 bg-positive/5' : 'border-border')}>
      <div className="flex items-center gap-2">
        <Scale className={'h-5 w-5 ' + (balanced ? 'text-positive' : 'text-ink-subtle')} aria-hidden="true" />
        <span className={'text-sm font-medium ' + (balanced ? 'text-positive' : 'text-ink-muted')}>
          {balanced ? t('reconciliation:reconcile.balanced') : t('reconciliation:reconcile.notBalanced')}
        </span>
      </div>
      <dl className="grid gap-2 text-sm">
        <Row label={t('reconciliation:reconcile.opening')} value={money(opening)} />
        <Row label={t('reconciliation:reconcile.movements')} value={money(summary.reconciledMovements)} />
        <Row label={t('reconciliation:reconcile.calculated')} value={money(summary.calculatedClosingBalance)} strong />
        <Row label={t('reconciliation:reconcile.closing')} value={money(closing)} />
        <Row
          label={t('reconciliation:reconcile.difference')}
          value={money(summary.difference)}
          tone={summary.balanced ? 'positive' : 'danger'}
          strong
        />
      </dl>
      {Number(summary.pendingTotal) !== 0 && (
        <p className="text-xs text-ink-muted">{t('reconciliation:reconcile.pending')}: {money(summary.pendingTotal)}</p>
      )}
      <p className={'text-xs ' + (summary.unresolvedLineCount === 0 ? 'text-ink-subtle' : 'text-warning')}>
        {summary.unresolvedLineCount === 0
          ? t('reconciliation:reconcile.resolvedAll')
          : t('reconciliation:reconcile.unresolvedCount', { count: summary.unresolvedLineCount })}
      </p>
      <p className="text-xs text-ink-subtle">{t('reconciliation:reconcile.greenHint')}</p>
    </Card>
  )
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'positive' | 'danger' }) {
  const toneClass = tone === 'positive' ? 'text-positive' : tone === 'danger' ? 'text-danger' : 'text-ink'
  return (
    <div className="flex items-center justify-between">
      <dt className="text-ink-muted">{label}</dt>
      <dd className={'tabular-nums ' + (strong ? 'font-semibold ' : '') + toneClass}>{value}</dd>
    </div>
  )
}

/** The trail is already restricted to this account's reconciliations by the query. */
function HistorySection({ audit }: { audit: ReconciliationAuditRow[] }) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-ink">{t('reconciliation:history.title')}</h2>
      {audit.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('reconciliation:history.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {audit.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-2 rounded-md bg-surface-muted p-2 text-sm">
              <span className="text-ink">{t(`reconciliation:history.action.${e.action}` as 'reconciliation:history.action.created')}</span>
              <span className="text-xs text-ink-muted">{formatDate(new Date(e.created_at), i18n.language)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

interface StartInput {
  openingBalance: string
  closingBalance: string
  periodStart: string | null
  periodEnd: string | null
  importId: string | null
  note: string | null
}

function StartReconciliation({
  accountCurrency,
  preselectedImportId,
  imports,
  onCreate,
  creating,
}: {
  accountCurrency: string
  preselectedImportId: string | null
  imports: {
    id: string
    statement_opening_balance: unknown
    statement_closing_balance: unknown
    period_start: string | null
    period_end: string | null
  }[]
  onCreate: (input: StartInput) => void
  creating: boolean
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const [opening, setOpening] = useState('')
  const [closing, setClosing] = useState('')
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [note, setNote] = useState('')
  const [importId, setImportId] = useState<string | null>(preselectedImportId)

  useEffect(() => {
    if (!preselectedImportId) return
    const imp = imports.find((i) => i.id === preselectedImportId)
    if (!imp) return
    if (imp.statement_opening_balance != null) setOpening(String(imp.statement_opening_balance))
    if (imp.statement_closing_balance != null) setClosing(String(imp.statement_closing_balance))
    if (imp.period_start) setPeriodStart(imp.period_start)
    if (imp.period_end) setPeriodEnd(imp.period_end)
    setImportId(preselectedImportId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectedImportId])

  const submit = () => {
    onCreate({
      openingBalance: opening.trim() === '' ? '0' : opening.trim(),
      closingBalance: closing.trim() === '' ? '0' : closing.trim(),
      periodStart: periodStart || null,
      periodEnd: periodEnd || null,
      importId,
      note: note.trim() || null,
    })
  }

  return (
    <Card elevation="plain" className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-ink">{t('reconciliation:reconcile.manualTitle')}</h2>
        <p className="text-xs text-ink-subtle">{t('reconciliation:reconcile.manualHint')}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label={`${t('reconciliation:reconcile.openingBalance')} (${accountCurrency})`} inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} />
        <Input label={`${t('reconciliation:reconcile.closingBalance')} (${accountCurrency})`} inputMode="decimal" value={closing} onChange={(e) => setClosing(e.target.value)} />
        <Input label={t('reconciliation:reconcile.periodStart')} type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
        <Input label={t('reconciliation:reconcile.periodEnd')} type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
      </div>
      <Input label={t('reconciliation:reconcile.note')} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex justify-end">
        <Button onClick={submit} loading={creating}>{t('reconciliation:reconcile.create')}</Button>
      </div>
    </Card>
  )
}
