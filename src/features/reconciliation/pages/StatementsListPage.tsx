import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAccounts } from '@/features/finance/useFinance'
import { useImportLineCounts, useStatementImports } from '../useReconciliation'
import { emptyBounded, lineCountsByImport, RECON_LIMITS } from '../queryScope'
import { buildStatementRows } from '../statementsModel'
import { StatementsListView } from '../components/StatementsListView'

/**
 * Premium 1.0 Gate 9b-b — the CONTAINER for `/app/money/statements`.
 *
 * It owns the queries, the router and the display model, and returns exactly
 * `StatementsListView` — the same component the dev preview mounts, so the
 * preview and production cannot drift.
 *
 * Both reads are the bounded, scoped ones from Gate 9b-a. Their truncation
 * metadata is passed straight through to the view rather than being absorbed
 * here: the surface that shows a number is the surface that must qualify it.
 */
export function StatementsListPage() {
  const { i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const navigate = useNavigate()
  const imports = useStatementImports()
  const accounts = useAccounts()

  const importRows = useMemo(() => imports.data?.rows ?? [], [imports.data])
  const importIds = useMemo(() => importRows.map((imp) => imp.id), [importRows])

  // The per-import row count is a single-column scan restricted to the imports
  // on this page (Gate 9b-a). When it cannot finish, the counts it could not
  // prove come back as unknown — never as a smaller number.
  const counts = useImportLineCounts(importIds)
  const { counts: countMap, exactFor } = useMemo(
    () => lineCountsByImport(counts.data ?? emptyBounded(RECON_LIMITS.lineCounts), importIds),
    [counts.data, importIds],
  )

  const accountNames = useMemo(
    () => new Map((accounts.data ?? []).map((account) => [account.id, account.name])),
    [accounts.data],
  )

  const rows = useMemo(
    () =>
      buildStatementRows({
        imports: importRows,
        counts: countMap,
        exactFor,
        accountNames,
        language: i18n.language,
      }),
    [importRows, countMap, exactFor, accountNames, i18n.language],
  )

  const hasAccounts = (accounts.data ?? []).some((account) => !account.is_archived)

  return (
    <StatementsListView
      rows={rows}
      isLoading={imports.isLoading || accounts.isLoading}
      isError={imports.isError}
      importsTruncated={imports.data?.isTruncated ?? false}
      countsTruncated={counts.data?.isTruncated ?? false}
      hasAccounts={hasAccounts}
      onImport={() => navigate('/app/money/statements/import')}
    />
  )
}
