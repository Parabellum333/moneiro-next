import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Button, Card, Input } from '@/components/ui'
import { useAccounts, useCategories, useHousehold } from '@/features/finance/useFinance'
import { useTransactionLookup } from '../useTransactionLookup'
import { formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'
import {
  useCompleteReconciliation,
  useConfirmMatch,
  useCreateReconciliation,
  useProposeMatch,
  useReconciliations,
  useReopenReconciliation,
  useRestoreLine,
  useStatementImports,
  useStatementLines,
  useStatementMatches,
  useTransactionEffects,
  useUnconfirmMatch,
} from '../useReconciliation'
import { computeLiveReconciliation } from '../reconLiveMath'
import { anyTruncated } from '../queryScope'
import { buildCandidates, lineToMatchLine } from '../reconMatching'
import { suggestMatches } from '../domain/statementMatchingEngine'
import {
  buildCandidateViews,
  buildLineViews,
  canConfirmCandidate,
  filterLineViews,
  groupMatchesByLine,
  summarize,
} from '../reconcileModel'
import {
  canReopen as canReopenStatus,
  INSPECTOR_CANDIDATE_LIMIT,
  isReconciliationReadOnly,
} from '../reconcileContract'
import type { ReconcileLineFilter } from '../reconcileContract'
import { ReconcileView } from '../components/ReconcileView'
import { AdjustmentModal } from '../components/AdjustmentModal'
import { AllocationEditorModal } from '../components/AllocationEditorModal'
import { CreateFromLineModal } from '../components/CreateFromLineModal'
import { IgnoreLineModal } from '../components/IgnoreLineModal'
import { useSingleFlight } from '../useSingleFlight'
import { reconciliationIntentSignature, useIdempotencyKey } from '../useIdempotencyKey'
import type { CandidateView } from '../reconcileModel'

/** A `t` bound to this page's namespaces — helpers receive it from the component. */
type RecT = TFunction<['common', 'navigation', 'errors', 'accessibility', 'reconciliation']>

/**
 * Premium 1.0 Gate 9b-c-a — the CONTAINER for `/app/money/:accountId/reconcile`.
 *
 * It owns routing, every query, every mutation and the modal state, and returns
 * exactly `ReconcileView` — the same component the dev preview mounts, so the
 * preview and production cannot drift.
 *
 * Every read is the bounded, scoped one from Gate 9b-a, and its truncation
 * metadata is passed straight through rather than absorbed. Every write goes
 * through the EXISTING service functions and their RPCs; this gate adds no RPC,
 * changes no SQL, and re-derives no money.
 *
 * **F-9b-2 remains open and deferred to Gate 11**: `ignoreLine`/`restoreLine`
 * still write the line status through PostgREST. This page presents and guards
 * them; it does not change that contract.
 */
export function ReconcilePage() {
  const { accountId } = useParams()
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const [params] = useSearchParams()
  const language = i18n.language

  const household = useHousehold()
  const accounts = useAccounts()

  const categories = useCategories()

  // Gate 9b-a — every read is scoped to the account being reconciled.
  const reconciliations = useReconciliations(accountId)
  const matches = useStatementMatches(accountId)
  const effects = useTransactionEffects(accountId)
  const imports = useStatementImports(accountId)

  const createRecon = useCreateReconciliation()
  const complete = useCompleteReconciliation()
  const reopen = useReopenReconciliation()
  const propose = useProposeMatch()
  const confirm = useConfirmMatch()
  const unconfirm = useUnconfirmMatch()
  const restore = useRestoreLine()
  const planLimitGate = usePlanLimitGate()

  // One idempotency key per CREATE INTENT. A retry of the same intent presents
  // the same key, so the UNIQUE `client_request_id` collapses the duplicate
  // instead of creating a second reconciliation; a genuinely different intent
  // gets a new key. Released only after a confirmed success.
  const createKey = useIdempotencyKey()

  const [filter, setFilter] = useState<ReconcileLineFilter>('all')
  const [search, setSearch] = useState('')
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [splitLineId, setSplitLineId] = useState<string | null>(null)
  const [ignoreLineId, setIgnoreLineId] = useState<string | null>(null)
  const [createLineId, setCreateLineId] = useState<string | null>(null)
  const [finalizeError, setFinalizeError] = useState<string | null>(null)

  const account = (accounts.data ?? []).find((a) => a.id === accountId) ?? null
  const accountRecons = useMemo(() => reconciliations.data?.rows ?? [], [reconciliations.data])
  const current = accountRecons.find((r) => r.status === 'draft' || r.status === 'reopened') ?? null
  const latestCompleted = accountRecons.find((r) => r.status === 'completed') ?? null
  // The reconciliation on screen: the open one, or the finalized one when there
  // is none open — a completed reconciliation is still worth reading.
  const shown = current ?? latestCompleted
  const readOnly = shown ? isReconciliationReadOnly(shown.status) : false

  // Lines feed the summary only through the reconciliation's import
  // (`computeLiveReconciliation` consults them solely in its `importId != null`
  // branch), so scoping to that import is exactly what the math reads.
  const lines = useStatementLines({ importId: shown?.import_id ?? undefined, accountId })

  const linesRows = useMemo(() => lines.data?.rows ?? [], [lines.data])
  const matchRows = useMemo(() => matches.data?.rows ?? [], [matches.data])
  const effectRows = useMemo(() => effects.data?.rows ?? [], [effects.data])

  const result = useMemo(() => {
    if (!shown) return null
    return computeLiveReconciliation(shown, matchRows, effectRows, linesRows)
  }, [shown, matchRows, effectRows, linesRows])

  const partial = anyTruncated(matches.data, effects.data, lines.data)

  const matchesByLine = useMemo(() => groupMatchesByLine(matchRows), [matchRows])

  const lineViews = useMemo(
    () =>
      buildLineViews({
        lines: linesRows,
        matchesByLine,
        isLiability: account?.is_liability ?? false,
        readOnly,
        language,
      }),
    [linesRows, matchesByLine, account, readOnly, language],
  )

  const visibleLines = useMemo(
    () => filterLineViews(lineViews, filter, search),
    [lineViews, filter, search],
  )

  // A selection that the current filter/search hides would leave the inspector
  // showing a row the user cannot see.
  useEffect(() => {
    if (selectedLineId && !visibleLines.some((line) => line.id === selectedLineId)) {
      setSelectedLineId(null)
    }
  }, [visibleLines, selectedLineId])

  /**
   * Gate 9b-e-e-b (finding F-9b-e-e-2) — the enrichment source.
   *
   * This used to be `useTransactions()`: household-wide, capped at 100 newest
   * rows, joined against effects that are account-scoped and bounded at 1000.
   * A transaction older than that hundred arrived as `undefined`, so its
   * candidate lost `merchant` and `description` — and with them the matching
   * engine's `0.1 * jaccard` text overlap and the `text_similar` reason it
   * displays. Now the ids the candidates already reference are fetched
   * directly, so every candidate is enriched regardless of its age.
   *
   * The engine, its scores, its reasons and candidate eligibility are
   * unchanged; only the two fields that were silently missing now arrive.
   */
  const enrichmentIds = useMemo(() => {
    const ids = new Set<string>()
    for (const e of effectRows) if (e.transaction_id) ids.add(e.transaction_id)
    for (const m of matchRows) if (m.transaction_id) ids.add(m.transaction_id)
    return [...ids]
  }, [effectRows, matchRows])

  const transactions = useTransactionLookup(enrichmentIds)

  const candidates = useMemo(
    () => buildCandidates(effectRows, transactions.transactions, matchRows),
    [effectRows, transactions.transactions, matchRows],
  )

  const txLabel = useMemo(() => {
    const byId = transactions.byId
    return (id: string) => {
      const tx = byId.get(id)
      return tx?.description || tx?.merchant || id.slice(0, 8)
    }
  }, [transactions.byId])

  const selectedLineRow = linesRows.find((line) => line.id === selectedLineId) ?? null

  // The engine's own suggestions for the selected line, in the engine's own
  // order. Nothing is re-scored, re-ranked or filtered further here.
  const candidateViews = useMemo(() => {
    if (!selectedLineRow) return []
    const suggestions = suggestMatches(lineToMatchLine(selectedLineRow), candidates).suggestions
    return buildCandidateViews({
      suggestions: suggestions.slice(0, INSPECTOR_CANDIDATE_LIMIT),
      candidates,
      txLabel,
      language,
    })
  }, [selectedLineRow, candidates, txLabel, language])

  // --- writes ---------------------------------------------------------------
  // Every write is single-flight: a second click while one is in flight is
  // dropped, so a double-click can never issue two mutations. The RPCs are
  // idempotent on the server as well (`confirm_statement_match` and
  // `complete_account_reconciliation` both return early when the row is already
  // in the target state) — this is the client half of that, not a replacement.
  const finalizeFlight = useSingleFlight()
  const reopenFlight = useSingleFlight()
  const createFlight = useSingleFlight()
  const lineFlight = useSingleFlight<{ lineId: string; action: string }>()

  const startReconciliation = (input: StartInput) =>
    createFlight.run(async () => {
      if (!account) return
      const intent = { accountId: account.id, ...input }
      setFinalizeError(null)
      try {
        await createRecon.mutateAsync({
          ...intent,
          // Same intent → same key, so a retry after an ambiguous failure is
          // deduplicated by the database rather than duplicated by us.
          clientRequestId: createKey.keyFor(reconciliationIntentSignature(intent)),
        })
        // Only a CONFIRMED success releases the key.
        createKey.release()
      } catch {
        // The key is deliberately kept, so the user's retry reuses it.
        setFinalizeError(t('reconciliation:errors.generic'))
      }
    })

  const finalize = () =>
    finalizeFlight.run(async () => {
      if (!current) return
      setFinalizeError(null)
      try {
        await complete.mutateAsync(current.id)
      } catch (error) {
        // No client-side pre-check for the statement-import quota — it cannot be
        // counted reliably from already-fetched data, so the server's rejection
        // is the only signal. Only fall back to the generic message when it is
        // NOT the entitlement limit.
        if (planLimitGate.handleError(error)) return
        setFinalizeError(t('reconciliation:reconcile.cannotFinalize'))
      }
    })

  const reopenCurrent = () =>
    reopenFlight.run(async () => {
      if (!latestCompleted) return
      setFinalizeError(null)
      try {
        await reopen.mutateAsync(latestCompleted.id)
      } catch {
        setFinalizeError(t('reconciliation:errors.generic'))
      }
    })

  const confirmCandidate = (lineId: string, candidate: CandidateView) =>
    lineFlight.run(async () => {
      const line = linesRows.find((row) => row.id === lineId)
      if (!line || !household.data) return
      // Defence in depth: the view already withholds the action for an
      // ineligible candidate, and the database caps the allocation. Neither is
      // a reason for this path to accept one.
      if (!canConfirmCandidate(candidate)) return
      setFinalizeError(null)
      try {
        // The existing two-step flow, unchanged: propose the match, then confirm
        // it through the RPC that validates account, currency, sign and the
        // allocation cap.
        const matchId = await propose.mutateAsync({
          householdId: household.data,
          statementLineId: line.id,
          transactionId: candidate.transactionId,
          accountId: line.account_id,
          allocatedAmount: candidate.allocatedAmount,
          confidence: candidate.score,
          reasons: candidate.reasons,
        })
        await confirm.mutateAsync(matchId)
      } catch {
        setFinalizeError(t('reconciliation:errors.generic'))
      }
    }, { lineId, action: 'confirm' })

  const unconfirmMatch = (matchId: string, lineId: string) =>
    lineFlight.run(async () => {
      setFinalizeError(null)
      try {
        await unconfirm.mutateAsync(matchId)
      } catch {
        setFinalizeError(t('reconciliation:errors.generic'))
      }
    }, { lineId, action: 'unconfirm' })

  const restoreIgnored = (lineId: string) =>
    lineFlight.run(async () => {
      setFinalizeError(null)
      try {
        // F-9b-2: still a direct PostgREST status write. Unchanged here.
        await restore.mutateAsync(lineId)
      } catch {
        setFinalizeError(t('reconciliation:errors.generic'))
      }
    }, { lineId, action: 'restore' })

  // Identity is about the ACCOUNT: an account with no reconciliation yet still
  // has a page, and that page is the start surface.
  const identity = account
    ? {
        accountName: account.name,
        currency: account.currency,
        status: shown?.status ?? null,
        importLabel: shown?.import_id
          ? (imports.data?.rows ?? []).find((imp) => imp.id === shown.import_id)?.file_name ??
            t('reconciliation:statements.title')
          : null,
        importHref: shown?.import_id ? `/app/money/statements/${shown.import_id}` : null,
        periodLabel: shown ? periodLabel(shown.period_start, shown.period_end, language) : null,
        openingLabel: shown
          ? formatMoney(String(shown.statement_opening_balance), account.currency, language)
          : null,
        closingLabel: shown
          ? formatMoney(String(shown.statement_closing_balance), account.currency, language)
          : null,
      }
    : null

  const splitLine = linesRows.find((line) => line.id === splitLineId) ?? null
  const createLine = linesRows.find((line) => line.id === createLineId) ?? null

  return (
    <>
      <ReconcileView
        identity={identity}
        isLoading={accounts.isLoading || reconciliations.isLoading}
        accountMissing={!accounts.isLoading && !account}
        startSurface={
          <StartReconciliation
            accountCurrency={account?.currency ?? 'RON'}
            preselectedImportId={params.get('import')}
            imports={imports.data?.rows ?? []}
            onCreate={startReconciliation}
            creating={createFlight.pending}
            t={t}
          />
        }
        sectionErrors={{
          lines: lines.isError,
          candidates: effects.isError || transactions.isError,
          summary: matches.isError || reconciliations.isError,
          imports: imports.isError,
        }}
        summary={summarize(linesRows, partial)}
        result={result}
        lines={lineViews}
        visibleLines={visibleLines}
        filter={filter}
        onFilterChange={setFilter}
        search={search}
        onSearchChange={setSearch}
        selectedLineId={selectedLineId}
        onSelectLine={setSelectedLineId}
        candidates={candidateViews}
        linesTruncated={lines.data?.isTruncated ?? false}
        candidatesTruncated={anyTruncated(effects.data, matches.data)}
        readOnly={readOnly}
        canReopen={Boolean(latestCompleted) && !current && canReopenStatus(shown?.status ?? '')}
        finalizeLooksReady={result?.canComplete ?? false}
        finalizePending={finalizeFlight.pending}
        reopenPending={reopenFlight.pending}
        pendingLineAction={lineFlight.context}
        finalizeError={finalizeError}
        onFinalize={finalize}
        onReopen={reopenCurrent}
        onAdjust={() => setAdjustOpen(true)}
        onConfirmCandidate={confirmCandidate}
        onSplit={setSplitLineId}
        onUnconfirm={unconfirmMatch}
        onIgnore={setIgnoreLineId}
        onRestore={restoreIgnored}
        onCreateTransaction={setCreateLineId}
        txLabel={txLabel}
        language={language}
        backHref={account ? `/app/money/${account.id}` : '/app/money'}
      />

      {current && (
        <AdjustmentModal
          open={adjustOpen}
          onClose={() => setAdjustOpen(false)}
          reconciliationId={current.id}
          suggestedAmount={result?.difference ?? '0'}
        />
      )}

      {/* Mounted only while open — Gate 9b-b.1 measured what mounting a modal
          per row costs at the read cap. */}
      {splitLine && (
        <AllocationEditorModal
          open
          onClose={() => setSplitLineId(null)}
          line={splitLine}
          candidates={candidates}
          initialAllocations={(matchesByLine.get(splitLine.id) ?? [])
            .filter((m) => m.status === 'confirmed')
            .map((m) => ({ transactionId: m.transaction_id, amount: String(m.allocated_amount) }))}
        />
      )}

      {ignoreLineId && (
        <IgnoreLineModal open onClose={() => setIgnoreLineId(null)} lineId={ignoreLineId} />
      )}

      {createLine && (
        <CreateFromLineModal
          open
          onClose={() => setCreateLineId(null)}
          line={createLine}
          account={account}
          accounts={accounts.data ?? []}
          categories={categories.data ?? []}
        />
      )}

      {planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </>
  )
}

/** `2026-03-01 – 2026-03-31`, localized, or null when no period was recorded. */
function periodLabel(start: string | null, end: string | null, language: string): string | null {
  if (!start && !end) return null
  const from = start ? formatIsoDate(start, language) : '—'
  const to = end ? formatIsoDate(end, language) : '—'
  return `${from} – ${to}`
}

interface StartInput {
  openingBalance: string
  closingBalance: string
  periodStart: string | null
  periodEnd: string | null
  importId: string | null
  note: string | null
}

/**
 * The start surface, unchanged in behaviour from the pre-9b-c page: it creates a
 * reconciliation through the same `create_account_reconciliation` RPC, with the
 * same fields.
 */
function StartReconciliation({
  accountCurrency,
  preselectedImportId,
  imports,
  onCreate,
  creating,
  t,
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
  t: RecT
}) {
  const [opening, setOpening] = useState('')
  const [closing, setClosing] = useState('')
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [note, setNote] = useState('')
  const [importId, setImportId] = useState<string | null>(preselectedImportId)

  useEffect(() => {
    if (!preselectedImportId) return
    const imp = imports.find((entry) => entry.id === preselectedImportId)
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
      <p className="max-w-prose text-xs text-ink-subtle">
        {t('reconciliation:reconcile.manualHint')}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label={`${t('reconciliation:reconcile.openingBalance')} (${accountCurrency})`}
          inputMode="decimal"
          value={opening}
          onChange={(event) => setOpening(event.target.value)}
        />
        <Input
          label={`${t('reconciliation:reconcile.closingBalance')} (${accountCurrency})`}
          inputMode="decimal"
          value={closing}
          onChange={(event) => setClosing(event.target.value)}
        />
        <Input
          label={t('reconciliation:reconcile.periodStart')}
          type="date"
          value={periodStart}
          onChange={(event) => setPeriodStart(event.target.value)}
        />
        <Input
          label={t('reconciliation:reconcile.periodEnd')}
          type="date"
          value={periodEnd}
          onChange={(event) => setPeriodEnd(event.target.value)}
        />
      </div>
      <Input
        label={t('reconciliation:reconcile.note')}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="flex justify-end">
        <Button onClick={submit} loading={creating} disabled={creating}>
          {t('reconciliation:reconcile.create')}
        </Button>
      </div>
    </Card>
  )
}
