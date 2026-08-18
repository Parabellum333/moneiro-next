import { useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

/** A `t` bound to this page's namespaces — helpers receive it from the component. */
type RecT = TFunction<['common', 'navigation', 'errors', 'accessibility', 'reconciliation']>
import { FileUp, Loader2, Upload, X } from 'lucide-react'
import { Alert, BackLink, Badge, Button, Card, Select } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAccounts, useHousehold } from '@/features/finance/useFinance'
import { formatMoney } from '@/features/finance/money'
import { useStatementFile } from '../useStatementFile'
import {
  useAccountFingerprints,
  useAddLines,
  useCreateImport,
  useImportsWithHash,
} from '../useReconciliation'
import { mapCsvRows, parseCsvRows } from '../parsers/csv'
import type { CsvMapping } from '../parsers/csv'
import { COMMON_DATE_FORMATS } from '../parsers/dates'
import { describeSign } from '../parsers/normalize'
import { enforceLineLimit } from '../parsers/index'
import type { ParsedStatement } from '../parsers/types'
import { buildImportLines } from '../importBuild'
import { CsvMappingForm } from '../components/CsvMappingForm'

type Step = 'file' | 'map' | 'preview' | 'confirm'

const DEFAULT_MAPPING: CsvMapping = {
  hasHeader: true,
  dateFormat: COMMON_DATE_FORMATS[0],
  signMode: 'signed',
  invertSign: false,
  decimalSeparator: undefined,
  thousandsSeparator: undefined,
  columns: { bookingDate: 0, amount: 1, description: 2 },
}

export function StatementImportPage() {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const household = useHousehold()
  const accounts = useAccounts()
  const file = useStatementFile()
  const createImport = useCreateImport()
  const addLines = useAddLines()

  const preselectedAccount = params.get('account')
  const [accountId, setAccountId] = useState(preselectedAccount ?? '')
  // Gate 9b-a — the dedup fingerprints of the SELECTED account only, one column
  // wide, instead of every statement line in the household. Declared here
  // because it depends on the selection above; idle until one is made.
  const existingLines = useAccountFingerprints(accountId || null)
  const [step, setStep] = useState<Step>('file')
  const [mapping, setMapping] = useState<CsvMapping>(DEFAULT_MAPPING)
  const [appliedProfileName, setAppliedProfileName] = useState<string | null>(null)
  const [committing, setCommitting] = useState(false)
  const [commitError, setCommitError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Stable per (file, account) so a retry never creates a duplicate import.
  const reqIdRef = useRef<{ key: string; id: string } | null>(null)
  const reqKey = `${file.state.status === 'ready' ? file.state.hash : ''}:${accountId}`
  if (reqIdRef.current?.key !== reqKey) reqIdRef.current = { key: reqKey, id: crypto.randomUUID() }
  const clientRequestId = reqIdRef.current.id

  const accountList = (accounts.data ?? []).filter((a) => !a.is_archived)
  const account = accountList.find((a) => a.id === accountId) ?? null
  const hashCheck = useImportsWithHash(accountId || null, file.state.status === 'ready' ? file.state.hash : null)

  // Parsed statement: from the worker (non-CSV) or from the live CSV mapping.
  const parsed: ParsedStatement | null = useMemo(() => {
    if (file.state.status !== 'ready') return null
    if (file.state.format === 'csv' && file.state.text != null) {
      const rows = parseCsvRows(file.state.text, mapping.delimiter ?? file.state.delimiter ?? ',')
      return enforceLineLimit(mapCsvRows(rows, mapping))
    }
    return file.state.parsed ?? null
  }, [file.state, mapping])

  const existingFingerprints = useMemo(() => {
    const set = new Set<string>()
    for (const l of existingLines.data?.rows ?? []) set.add(l.fingerprint)
    return set
  }, [existingLines.data])

  const dedup = useMemo(() => {
    if (!parsed || !account || !household.data) return null
    return buildImportLines(parsed, {
      householdId: household.data,
      importId: '',
      accountId: account.id,
      accountCurrency: account.currency,
      existingFingerprints,
    })
  }, [parsed, account, household.data, existingFingerprints])

  const onPickFile = (f: File | null | undefined) => {
    if (!f) return
    setCommitError(null)
    void file.process(f, mapping.dateFormat)
  }

  const goAfterFile = () => {
    if (file.state.status !== 'ready') return
    if (file.state.format === 'csv') {
      if (mapping.delimiter == null) setMapping((m) => ({ ...m, delimiter: file.state.status === 'ready' ? file.state.delimiter : undefined }))
      setStep('map')
    } else {
      setStep('preview')
    }
  }

  const commit = async () => {
    if (!parsed || !account || !household.data || !user?.id || file.state.status !== 'ready') return
    setCommitting(true)
    setCommitError(null)
    try {
      const importId = await createImport.mutateAsync({
        householdId: household.data,
        accountId: account.id,
        currency: account.currency,
        format: file.state.format,
        fileName: file.state.fileName,
        fileHash: file.state.hash,
        periodStart: parsed.meta.periodStart,
        periodEnd: parsed.meta.periodEnd,
        openingBalance: parsed.meta.openingBalance,
        closingBalance: parsed.meta.closingBalance,
        importedBy: user.id,
        clientRequestId,
      })
      const build = buildImportLines(parsed, {
        householdId: household.data,
        importId,
        accountId: account.id,
        accountCurrency: account.currency,
        existingFingerprints,
      })
      if (build.newInputs.length > 0) await addLines.mutateAsync(build.newInputs)
      navigate(`/app/money/statements/${importId}`)
    } catch {
      setCommitError(t('reconciliation:errors.generic'))
    } finally {
      setCommitting(false)
    }
  }

  const money = (v: string) => formatMoney(v, account?.currency ?? 'RON', i18n.language)

  return (
    <div className="flex flex-col gap-6">
      <BackLink to="/app/money/statements">{t('reconciliation:detail.back')}</BackLink>

      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{t('reconciliation:wizard.title')}</h1>
        <p className="text-sm text-ink-muted">{t('reconciliation:wizard.privacy')}</p>
      </header>

      <Stepper current={step} isCsv={file.state.status === 'ready' && file.state.format === 'csv'} />

      {step === 'file' && (
        <Card elevation="plain" className="flex flex-col gap-4 p-4">
          <Select
            label={t('reconciliation:wizard.account')}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            placeholder={t('reconciliation:wizard.selectAccount')}
            options={accountList.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))}
          />

          <div
            className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border p-6 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              onPickFile(e.dataTransfer.files?.[0])
            }}
          >
            <FileUp className="h-8 w-8 text-ink-subtle" aria-hidden="true" />
            <p className="text-sm text-ink-muted">{t('reconciliation:wizard.dropHint')}</p>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.txt,.ofx,.qfx,.qif,.xml,text/csv,application/xml"
              className="sr-only"
              onChange={(e) => onPickFile(e.target.files?.[0])}
            />
            <Button
              variant="secondary"
              leadingIcon={<Upload className="h-5 w-5" aria-hidden="true" />}
              onClick={() => inputRef.current?.click()}
              disabled={!accountId}
            >
              {file.state.status === 'ready' ? t('reconciliation:wizard.chooseAnother') : t('reconciliation:wizard.chooseFile')}
            </Button>
            <p className="text-xs text-ink-subtle">{t('reconciliation:wizard.maxSize')}</p>
            <p className="text-xs text-ink-subtle">{t('reconciliation:wizard.formats')}</p>
          </div>

          {!accountId && <Alert tone="info">{t('reconciliation:wizard.needAccount')}</Alert>}

          {file.state.status === 'processing' && (
            <div className="flex items-center justify-between gap-3 rounded-md bg-surface-muted p-3">
              <span className="inline-flex items-center gap-2 text-sm text-ink">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {t('reconciliation:wizard.processing')}
              </span>
              <Button variant="ghost" leadingIcon={<X className="h-4 w-4" aria-hidden="true" />} onClick={file.cancel}>
                {t('reconciliation:wizard.cancel')}
              </Button>
            </div>
          )}

          {file.state.status === 'error' && <Alert tone="danger">{fileErrorMessage(file.state.code, t)}</Alert>}

          {file.state.status === 'ready' && (
            <div className="flex flex-col gap-2 rounded-md bg-surface-muted p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-ink">{file.state.fileName}</span>
                <Badge tone="neutral">{t('reconciliation:wizard.detectedFormat')}: {file.state.format.toUpperCase()}</Badge>
              </div>
              {hashCheck.data && hashCheck.data.length > 0 && (
                <Alert tone="warning">{t('reconciliation:wizard.repeatWarning')}</Alert>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <Button onClick={goAfterFile} disabled={file.state.status !== 'ready' || !accountId}>
              {t('reconciliation:wizard.next')}
            </Button>
          </div>
        </Card>
      )}

      {step === 'map' && file.state.status === 'ready' && file.state.format === 'csv' && file.state.text != null && (
        <CsvMappingForm
          text={file.state.text}
          delimiter={file.state.delimiter ?? ','}
          mapping={mapping}
          onChange={setMapping}
          accountId={accountId || null}
          onProfileApplied={setAppliedProfileName}
          onBack={() => setStep('file')}
          onNext={() => setStep('preview')}
        />
      )}

      {step === 'preview' && parsed && dedup && account && (
        <Card elevation="plain" className="flex flex-col gap-4 p-4">
          <h2 className="text-lg font-semibold text-ink">{t('reconciliation:preview.title')}</h2>

          {existingLines.data?.isTruncated && (
            <Alert tone="warning">{t('reconciliation:bounded.fingerprints')}</Alert>
          )}

          <div className="flex flex-wrap gap-2">
            <Badge tone="positive">{t('reconciliation:preview.newLines')}: {dedup.newLines.length}</Badge>
            <Badge tone="neutral">{t('reconciliation:preview.duplicates')}: {dedup.duplicateCount}</Badge>
            {parsed.errors.length > 0 && <Badge tone="warning">{t('reconciliation:preview.errors')}: {parsed.errors.length}</Badge>}
            <Badge tone="neutral">{t('reconciliation:preview.total')}: {parsed.lines.length}</Badge>
          </div>

          {parsed.meta.openingBalance != null && (
            <p className="text-sm text-ink-muted">
              {t('reconciliation:reconcile.opening')}: {money(parsed.meta.openingBalance)}
              {parsed.meta.closingBalance != null && ` · ${t('reconciliation:reconcile.closing')}: ${money(parsed.meta.closingBalance)}`}
            </p>
          )}

          <PreviewTable rows={dedup.newLines} isLiability={account.is_liability} money={money} />

          {parsed.errors.length > 0 && (
            <div className="flex flex-col gap-1 rounded-md bg-surface-muted p-3">
              {parsed.errors.slice(0, 8).map((err, i) => (
                <p key={i} className="text-xs text-ink-muted">{t('reconciliation:preview.errorRow', { row: err.row, message: err.message })}</p>
              ))}
            </div>
          )}

          {dedup.newLines.length === 0 && <Alert tone="info">{t('reconciliation:preview.noNew')}</Alert>}

          {/* Step 3 (preview) never writes to the server — it only continues. */}
          <div className="flex items-center justify-between">
            <Button variant="secondary" onClick={() => setStep(file.state.status === 'ready' && file.state.format === 'csv' ? 'map' : 'file')}>
              {t('reconciliation:wizard.back')}
            </Button>
            <Button onClick={() => setStep('confirm')} disabled={dedup.newLines.length === 0}>
              {t('reconciliation:wizard.next')}
            </Button>
          </div>
        </Card>
      )}

      {step === 'confirm' && parsed && dedup && account && (
        <Card elevation="plain" className="flex flex-col gap-4 p-4">
          <h2 className="text-lg font-semibold text-ink">{t('reconciliation:confirm.title')}</h2>

          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <SummaryRow label={t('reconciliation:confirm.account')} value={account.name} />
            <SummaryRow label={t('reconciliation:confirm.format')} value={file.state.status === 'ready' ? file.state.format.toUpperCase() : ''} />
            <SummaryRow label={t('reconciliation:confirm.currency')} value={account.currency} />
            <SummaryRow
              label={t('reconciliation:confirm.period')}
              value={parsed.meta.periodStart || parsed.meta.periodEnd ? `${parsed.meta.periodStart ?? '—'} → ${parsed.meta.periodEnd ?? '—'}` : '—'}
            />
            <SummaryRow label={t('reconciliation:confirm.opening')} value={parsed.meta.openingBalance != null ? money(parsed.meta.openingBalance) : '—'} />
            <SummaryRow label={t('reconciliation:confirm.closing')} value={parsed.meta.closingBalance != null ? money(parsed.meta.closingBalance) : '—'} />
            <SummaryRow label={t('reconciliation:confirm.totalLines')} value={String(parsed.lines.length + parsed.errors.length)} />
            <SummaryRow label={t('reconciliation:confirm.validLines')} value={String(parsed.lines.length)} />
            <SummaryRow label={t('reconciliation:confirm.duplicates')} value={String(dedup.duplicateCount)} />
            <SummaryRow label={t('reconciliation:confirm.invalidLines')} value={String(parsed.errors.length)} />
            <SummaryRow label={t('reconciliation:confirm.willImport')} value={String(dedup.newLines.length)} strong />
            <SummaryRow label={t('reconciliation:confirm.profile')} value={appliedProfileName ?? t('reconciliation:confirm.noProfile')} />
          </dl>

          {parsed.errors.length > 0 && (
            <Alert tone="warning">{t('reconciliation:confirm.warnings')}: {parsed.errors.length}</Alert>
          )}
          {hashCheck.data && hashCheck.data.length > 0 && (
            <Alert tone="warning">{t('reconciliation:wizard.repeatWarning')}</Alert>
          )}
          <Alert tone="info">{t('reconciliation:confirm.rawNotUploaded')}</Alert>

          {commitError && <Alert tone="danger">{commitError}</Alert>}

          <div className="flex items-center justify-between">
            <Button variant="secondary" onClick={() => setStep('preview')} disabled={committing}>
              {t('reconciliation:confirm.back')}
            </Button>
            <Button onClick={commit} loading={committing} disabled={dedup.newLines.length === 0 || committing}>
              {commitError ? t('reconciliation:confirm.retry') : t('reconciliation:confirm.confirm')}
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}

function SummaryRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-md bg-surface-muted px-3 py-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd className={'text-end ' + (strong ? 'font-semibold text-ink' : 'text-ink')}>{value}</dd>
    </div>
  )
}

function Stepper({ current, isCsv }: { current: Step; isCsv: boolean }) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const steps: { key: Step; label: string }[] = [
    { key: 'file', label: t('reconciliation:wizard.stepFile') },
    ...(isCsv ? [{ key: 'map' as Step, label: t('reconciliation:wizard.stepMap') }] : []),
    { key: 'preview', label: t('reconciliation:wizard.stepPreview') },
    { key: 'confirm', label: t('reconciliation:wizard.stepConfirm') },
  ]
  const currentIdx = steps.findIndex((s) => s.key === current)
  return (
    <ol className="flex flex-wrap gap-2" aria-label={t('reconciliation:wizard.title')}>
      {steps.map((s, i) => (
        <li
          key={s.key}
          aria-current={s.key === current ? 'step' : undefined}
          className={
            'inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm ' +
            (i <= currentIdx ? 'bg-primary/10 text-primary' : 'bg-surface-muted text-ink-muted')
          }
        >
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-current/20 text-xs font-semibold">{i + 1}</span>
          {s.label}
        </li>
      ))}
    </ol>
  )
}

function PreviewTable({
  rows,
  isLiability,
  money,
}: {
  rows: { bookingDate: string; description: string; amount: string; balanceAfter: string | null }[]
  isLiability: boolean
  money: (v: string) => string
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const shown = rows.slice(0, 20)
  const kind = isLiability ? 'liability' : 'asset'
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] text-sm">
        <thead>
          <tr className="border-b border-border text-start text-ink-muted">
            <th className="py-2 pe-3 font-medium">{t('reconciliation:preview.colDate')}</th>
            <th className="py-2 pe-3 font-medium">{t('reconciliation:preview.colDescription')}</th>
            <th className="py-2 pe-3 font-medium">{t('reconciliation:preview.colDirection')}</th>
            <th className="py-2 text-end font-medium">{t('reconciliation:preview.colAmount')}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => {
            const sign = describeSign(r.amount, kind)
            const label = directionLabel(sign, t)
            return (
              <tr key={i} className="border-b border-border/60">
                <td className="py-2 pe-3 tabular-nums text-ink">{r.bookingDate}</td>
                <td className="py-2 pe-3 text-ink">{r.description}</td>
                <td className="py-2 pe-3"><Badge tone={sign.direction === 'in' ? 'positive' : 'neutral'}>{label}</Badge></td>
                <td className={'py-2 text-end tabular-nums ' + (r.amount.startsWith('-') ? 'text-ink' : 'text-positive')}>{money(r.amount)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {rows.length > shown.length && (
        <p className="mt-2 text-xs text-ink-subtle">{t('reconciliation:preview.moreRows', { count: rows.length - shown.length })}</p>
      )}
    </div>
  )
}

function directionLabel(sign: ReturnType<typeof describeSign>, t: RecT): string {
  if (sign.direction === 'zero') return '—'
  if (sign.debtEffect) return t(sign.debtEffect === 'decrease' ? 'reconciliation:preview.debtDown' : 'reconciliation:preview.debtUp')
  return t(sign.direction === 'in' ? 'reconciliation:preview.in' : 'reconciliation:preview.out')
}

function fileErrorMessage(code: string, t: RecT): string {
  switch (code) {
    case 'file_too_large':
      return t('reconciliation:errors.file_too_large')
    case 'unknown_format':
      return t('reconciliation:errors.unknown_format')
    case 'read_failed':
      return t('reconciliation:errors.read_failed')
    case 'parse_failed':
      return t('reconciliation:errors.parse_failed')
    default:
      return t('reconciliation:errors.generic')
  }
}
