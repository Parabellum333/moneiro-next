import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FileUp, Inbox } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui'
import { useAccounts } from '@/features/finance/useFinance'
import { formatDate } from '@/i18n/format'
import { useImportLineCounts, useStatementImports } from '../useReconciliation'
import { emptyBounded, lineCountsByImport, RECON_LIMITS } from '../queryScope'
import type { BadgeTone } from '@/components/ui'

const STATUS_TONE: Record<string, BadgeTone> = {
  staging: 'neutral',
  reviewed: 'warning',
  committed: 'positive',
  archived: 'neutral',
}

export function StatementsListPage() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const navigate = useNavigate()
  const imports = useStatementImports()
  const accounts = useAccounts()

  const rows = useMemo(() => imports.data?.rows ?? [], [imports.data])
  const importIds = useMemo(() => rows.map((imp) => imp.id), [rows])

  // Gate 9b-a — the count no longer arrives by loading every statement line in
  // the household; it is a single-column scan restricted to the imports on this
  // page. When that scan hits its cap, the counts it could not finish are shown
  // as unknown rather than as a number that would be quietly too small.
  const counts = useImportLineCounts(importIds)
  const { counts: lineCount, exactFor } = useMemo(
    () => lineCountsByImport(counts.data ?? emptyBounded(RECON_LIMITS.lineCounts), importIds),
    [counts.data, importIds],
  )

  const accountName = useMemo(() => {
    const map = new Map((accounts.data ?? []).map((a) => [a.id, a.name]))
    return (id: string) => map.get(id) ?? '—'
  }, [accounts.data])

  const renderCount = (importId: string) =>
    exactFor.has(importId) ? String(lineCount.get(importId) ?? 0) : t('reconciliation:bounded.unknownCount')

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{t('reconciliation:statements.title')}</h1>
          <p className="text-sm text-ink-muted">{t('reconciliation:explain')}</p>
        </div>
        <Button
          onClick={() => navigate('/app/money/statements/import')}
          leadingIcon={<FileUp className="h-5 w-5" aria-hidden="true" />}
        >
          {t('reconciliation:actions.import')}
        </Button>
      </header>

      {imports.data?.isTruncated && (
        <Alert tone="info">{t('reconciliation:bounded.imports', { count: imports.data.limit })}</Alert>
      )}
      {counts.data?.isTruncated && <Alert tone="info">{t('reconciliation:bounded.lineCounts')}</Alert>}

      {imports.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={t('reconciliation:statements.empty')}
          description={t('reconciliation:statements.emptyHint')}
        />
      ) : (
        <>
          {/* Desktop table */}
          <Card elevation="plain" className="hidden overflow-x-auto p-0 sm:block">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="border-b border-border text-start text-ink-muted">
                  <th className="px-4 py-3 font-medium">{t('reconciliation:statements.colDate')}</th>
                  <th className="px-4 py-3 font-medium">{t('reconciliation:statements.colAccount')}</th>
                  <th className="px-4 py-3 font-medium">{t('reconciliation:statements.colFormat')}</th>
                  <th className="px-4 py-3 text-end font-medium">{t('reconciliation:statements.colLines')}</th>
                  <th className="px-4 py-3 font-medium">{t('reconciliation:statements.colStatus')}</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {rows.map((imp) => (
                  <tr key={imp.id} className="border-b border-border/60">
                    <td className="px-4 py-3 tabular-nums text-ink">{formatDate(new Date(imp.created_at), i18n.language)}</td>
                    <td className="px-4 py-3 text-ink">{accountName(imp.account_id)}</td>
                    <td className="px-4 py-3 uppercase text-ink-muted">{imp.format}</td>
                    <td className="px-4 py-3 text-end tabular-nums text-ink">{renderCount(imp.id)}</td>
                    <td className="px-4 py-3">
                      <Badge tone={STATUS_TONE[imp.status] ?? 'neutral'}>{t(`reconciliation:statements.status.${imp.status}` as 'reconciliation:statements.status.staging')}</Badge>
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Link to={`/app/money/statements/${imp.id}`} className="min-h-touch text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                        {t('reconciliation:statements.open')}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {/* Mobile cards */}
          <div className="flex flex-col gap-3 sm:hidden">
            {rows.map((imp) => (
              <Link key={imp.id} to={`/app/money/statements/${imp.id}`} className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                <Card elevation="plain" className="flex flex-col gap-2 p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink">{accountName(imp.account_id)}</span>
                    <Badge tone={STATUS_TONE[imp.status] ?? 'neutral'}>{t(`reconciliation:statements.status.${imp.status}` as 'reconciliation:statements.status.staging')}</Badge>
                  </div>
                  <div className="flex items-center justify-between text-sm text-ink-muted">
                    <span>{formatDate(new Date(imp.created_at), i18n.language)} · {imp.format.toUpperCase()}</span>
                    <span className="tabular-nums">{renderCount(imp.id)} {t('reconciliation:statements.colLines').toLowerCase()}</span>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
