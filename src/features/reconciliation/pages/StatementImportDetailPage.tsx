import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Scale } from 'lucide-react'
import { Alert, Badge, Button, Input, Skeleton } from '@/components/ui'
import { useAccounts, useCategories, useHousehold, useTransactions } from '@/features/finance/useFinance'
import {
  useReconciliationItems,
  useReconciliations,
  useStatementImports,
  useStatementLines,
  useStatementMatches,
  useTransactionEffects,
} from '../useReconciliation'
import { computeImportLock } from '../importLock'
import { buildCandidates } from '../reconMatching'
import { StatementLineItem } from '../components/StatementLineItem'
import type { StatementMatchRow } from '@/lib/supabase/database.types'

type Filter = 'all' | 'unmatched' | 'matched' | 'ignored'

export function StatementImportDetailPage() {
  const { importId } = useParams()
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const navigate = useNavigate()
  const household = useHousehold()
  const imports = useStatementImports()
  const lines = useStatementLines()
  const matches = useStatementMatches()
  const effects = useTransactionEffects()
  const transactions = useTransactions()
  const accounts = useAccounts()
  const categories = useCategories()
  const reconciliations = useReconciliations()
  const reconItems = useReconciliationItems()

  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')

  const imp = (imports.data ?? []).find((i) => i.id === importId) ?? null
  const account = imp ? (accounts.data ?? []).find((a) => a.id === imp.account_id) ?? null : null

  // The import is read-only only when ITS OWN linked reconciliation is completed;
  // otherwise only the individual lines snapshotted by a completed reconciliation
  // are locked (a completed manual reconciliation never locks an unrelated import).
  const { importLocked, lockedLineIds } = useMemo(
    () => computeImportLock(importId ?? '', reconciliations.data ?? [], reconItems.data ?? []),
    [importId, reconciliations.data, reconItems.data],
  )

  const candidates = useMemo(
    () => buildCandidates(effects.data ?? [], transactions.data ?? [], matches.data ?? []),
    [effects.data, transactions.data, matches.data],
  )

  const txLabel = useMemo(() => {
    const map = new Map((transactions.data ?? []).map((tx) => [tx.id, tx]))
    return (id: string) => {
      const tx = map.get(id)
      return tx?.description || tx?.merchant || id.slice(0, 8)
    }
  }, [transactions.data])

  const importLines = useMemo(() => {
    const all = (lines.data ?? []).filter((l) => l.import_id === importId)
    const q = search.trim().toLowerCase()
    return all.filter((l) => {
      const matchesFilter =
        filter === 'all' ||
        (filter === 'unmatched' && (l.status === 'unmatched' || l.status === 'suggested')) ||
        (filter === 'matched' && (l.status === 'matched' || l.status === 'created')) ||
        (filter === 'ignored' && l.status === 'ignored')
      const matchesSearch = q === '' || l.description.toLowerCase().includes(q) || (l.merchant ?? '').toLowerCase().includes(q)
      return matchesFilter && matchesSearch
    })
  }, [lines.data, importId, filter, search])

  const matchesByLine = useMemo(() => {
    const map = new Map<string, StatementMatchRow[]>()
    for (const m of matches.data ?? []) {
      const arr = map.get(m.statement_line_id) ?? []
      arr.push(m)
      map.set(m.statement_line_id, arr)
    }
    return map
  }, [matches.data])

  if (imports.isLoading || lines.isLoading) return <Skeleton className="h-64 w-full" />
  if (!imp) return <Alert tone="warning">{t('reconciliation:statements.empty')}</Alert>

  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: t('reconciliation:detail.filterAll') },
    { id: 'unmatched', label: t('reconciliation:detail.filterUnmatched') },
    { id: 'matched', label: t('reconciliation:detail.filterMatched') },
    { id: 'ignored', label: t('reconciliation:detail.filterIgnored') },
  ]

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/app/money/statements"
        className="inline-flex min-h-touch items-center gap-2 self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <ArrowLeft className="h-4 w-4 rtl-flip" aria-hidden="true" />
        {t('reconciliation:detail.back')}
      </Link>

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{account?.name ?? t('reconciliation:detail.title')}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            <span className="uppercase">{imp.format}</span>
            <Badge tone="neutral">{t(`reconciliation:statements.status.${imp.status}` as 'reconciliation:statements.status.staging')}</Badge>
            {imp.file_name && <span className="truncate">{imp.file_name}</span>}
          </div>
          {/* Accessible explanation of the lifecycle state (F3). */}
          <p className="text-xs text-ink-subtle">
            {t(`reconciliation:statements.statusExplain.${imp.status}` as 'reconciliation:statements.statusExplain.staging')}
          </p>
        </div>
        {account && (
          <Button
            variant="secondary"
            leadingIcon={<Scale className="h-5 w-5" aria-hidden="true" />}
            onClick={() => navigate(`/app/money/${account.id}/reconcile`)}
          >
            {t('reconciliation:actions.reconcile')}
          </Button>
        )}
      </header>

      <div role="tablist" aria-label={t('reconciliation:detail.lines')} className="inline-flex flex-wrap gap-1 rounded-lg bg-surface-muted p-1">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={
              'min-h-touch rounded-md px-4 text-sm font-medium transition-colors ' +
              (filter === f.id ? 'bg-surface text-ink shadow-card' : 'text-ink-muted hover:text-ink')
            }
          >
            {f.label}
          </button>
        ))}
      </div>

      <Input
        label={t('reconciliation:detail.search')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {importLines.length === 0 ? (
        <Alert tone="info">{t('reconciliation:detail.noSuggestions')}</Alert>
      ) : (
        <ul className="flex flex-col gap-3">
          {importLines.map((line) => (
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
              locked={importLocked || lockedLineIds.has(line.id)}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
