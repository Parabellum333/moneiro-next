import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAccounts, useCategories, useHousehold } from '@/features/finance/useFinance'
import { useTransactionLookup } from '../useTransactionLookup'
import { formatIsoDate } from '@/i18n/format'
import {
  useReconciliationItems,
  useReconciliations,
  useStatementImport,
  useStatementLines,
  useStatementMatches,
  useTransactionEffects,
} from '../useReconciliation'
import { anyTruncated } from '../queryScope'
import { computeImportLock } from '../importLock'
import { buildCandidates } from '../reconMatching'
import { filterLines, isoDayOf, periodLabel, tallyLines } from '../statementsModel'
import type { LineFilter } from '../statementsContract'
import { isLifecycleReadOnly } from '../statementsContract'
import { StatementDetailView } from '../components/StatementDetailView'
import { StatementLineItem } from '../components/StatementLineItem'
import type { StatementMatchRow } from '@/lib/supabase/database.types'

/**
 * Premium 1.0 Gate 9b-b — the CONTAINER for `/app/money/statements/:importId`.
 *
 * Owns routing, every query and the lock computation; returns exactly
 * `StatementDetailView` with the real `StatementLineItem`s as its children.
 *
 * The per-line matching interaction inside `StatementLineItem` is deliberately
 * untouched here — that is Gate 9b-c's subject. This gate reshapes the
 * statement AROUND those items.
 */
export function StatementImportDetailPage() {
  const { importId } = useParams()
  // The namespaces are loaded here, in the container, so the pure view below
  // never suspends mid-render.
  const { i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const navigate = useNavigate()
  const household = useHousehold()

  // Gate 9b-a — the import is fetched BY ID, and every other read is scoped to
  // the one account it belongs to. Nothing here reads a household-wide list.
  const importQuery = useStatementImport(importId)
  const imp = importQuery.data ?? null
  const accountId = imp?.account_id ?? null

  const lines = useStatementLines({ importId })
  const matches = useStatementMatches(accountId)
  const effects = useTransactionEffects(accountId)

  const accounts = useAccounts()
  const categories = useCategories()
  const reconciliations = useReconciliations(accountId)
  const reconItems = useReconciliationItems(accountId)

  const [filter, setFilter] = useState<LineFilter>('all')
  const [search, setSearch] = useState('')

  const account = imp ? (accounts.data ?? []).find((a) => a.id === imp.account_id) ?? null : null

  // The import is read-only only when ITS OWN linked reconciliation is completed;
  // otherwise only the individual lines snapshotted by a completed reconciliation
  // are locked (a completed manual reconciliation never locks an unrelated import).
  const { importLocked, lockedLineIds } = useMemo(
    () => computeImportLock(importId ?? '', reconciliations.data?.rows ?? [], reconItems.data?.rows ?? []),
    [importId, reconciliations.data, reconItems.data],
  )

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
    for (const e of effects.data?.rows ?? []) if (e.transaction_id) ids.add(e.transaction_id)
    for (const m of matches.data?.rows ?? []) if (m.transaction_id) ids.add(m.transaction_id)
    return [...ids]
  }, [effects.data, matches.data])

  const transactions = useTransactionLookup(enrichmentIds)

  const candidates = useMemo(
    () => buildCandidates(effects.data?.rows ?? [], transactions.transactions, matches.data?.rows ?? []),
    [effects.data, transactions.transactions, matches.data],
  )

  const txLabel = useMemo(() => {
    const map = transactions.byId
    return (id: string) => {
      const tx = map.get(id)
      return tx?.description || tx?.merchant || id.slice(0, 8)
    }
  }, [transactions.byId])

  // Already restricted to this import by the query; only filter/search here.
  const allLines = useMemo(() => lines.data?.rows ?? [], [lines.data])
  const tally = useMemo(() => tallyLines(allLines), [allLines])
  const visibleLines = useMemo(
    () => filterLines(allLines, filter, search),
    [allLines, filter, search],
  )

  const matchesByLine = useMemo(() => {
    const map = new Map<string, StatementMatchRow[]>()
    for (const match of matches.data?.rows ?? []) {
      const forLine = map.get(match.statement_line_id) ?? []
      forLine.push(match)
      map.set(match.statement_line_id, forLine)
    }
    return map
  }, [matches.data])

  const identity = imp
    ? {
        accountName: account?.name ?? null,
        currency: imp.currency,
        format: String(imp.format).toUpperCase(),
        fileName: imp.file_name,
        status: imp.status,
        importedLabel: formatIsoDate(isoDayOf(imp.created_at), i18n.language),
        periodLabel: periodLabel(imp.period_start, imp.period_end, i18n.language),
        openingBalance: imp.statement_opening_balance != null ? String(imp.statement_opening_balance) : null,
        closingBalance: imp.statement_closing_balance != null ? String(imp.statement_closing_balance) : null,
      }
    : null

  // The lifecycle's own read-only rule, and the per-reconciliation lock, are
  // two different things — both are respected, neither is invented here.
  const lifecycleReadOnly = imp ? isLifecycleReadOnly(imp.status) : false

  return (
    <StatementDetailView
      identity={identity}
      loadedCount={allLines.length}
      isLoading={importQuery.isLoading || lines.isLoading}
      isError={importQuery.isError || lines.isError}
      notFound={!importQuery.isLoading && !imp}
      tally={tally}
      visibleCount={visibleLines.length}
      filter={filter}
      onFilterChange={setFilter}
      search={search}
      onSearchChange={setSearch}
      linesTruncated={lines.data?.isTruncated ?? false}
      candidatesTruncated={anyTruncated(matches.data, effects.data)}
      reconcileHref={account ? `/app/money/${account.id}/reconcile` : null}
      onReconcile={() => account && navigate(`/app/money/${account.id}/reconcile`)}
      language={i18n.language}
    >
      {visibleLines.map((line) => (
        <StatementLineItem
          key={line.id}
          line={line}
          account={account}
          accounts={accounts.data ?? []}
          categories={categories.data ?? []}
          candidates={candidates}
          matchesForLine={matchesByLine.get(line.id) ?? []}
          txLabel={txLabel}
          householdId={household.data ?? ''}
          locked={importLocked || lifecycleReadOnly || lockedLineIds.has(line.id)}
        />
      ))}
    </StatementDetailView>
  )
}
