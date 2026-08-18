import { useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { BackLink } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAccounts, useHousehold } from '@/features/finance/useFinance'
import { formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { useStatementFile } from '../useStatementFile'
import { useAccountFingerprints, useAddLines, useCreateImport, useImportsWithHash } from '../useReconciliation'
import { mapCsvRows, parseCsvRows } from '../parsers/csv'
import type { CsvMapping } from '../parsers/csv'
import { COMMON_DATE_FORMATS } from '../parsers/dates'
import { enforceLineLimit } from '../parsers/index'
import type { ParsedStatement } from '../parsers/types'
import { buildImportLines } from '../importBuild'
import { CsvMappingForm } from '../components/CsvMappingForm'
import {
  ImportConfirmStep,
  ImportFileStep,
  ImportPreviewStep,
  WizardStepper,
} from '../components/ImportWizardSteps'
import { MAX_LINES } from '../statementsContract'
import type { ImportStep } from '../statementsContract'
import { isTruncationError, periodLabel, summarizeParsed } from '../statementsModel'

/** A `t` bound to this page's namespaces — helpers receive it from the component. */
type RecT = TFunction<['common', 'navigation', 'errors', 'accessibility', 'reconciliation']>

/**
 * Premium 1.0 Gate 9b-b — the CONTAINER for `/app/money/statements/import`.
 *
 * Every hook, every piece of wizard state and the single write path live here;
 * the steps themselves are the pure components in `ImportWizardSteps.tsx`,
 * which is what the dev preview mounts.
 *
 * The pipeline below is untouched by this gate: `useStatementFile` still
 * detects the format and parses in a worker, `enforceLineLimit` still caps at
 * `MAX_LINES`, `buildImportLines` still does the fingerprint dedup, and the
 * raw file never leaves the browser. This gate changed how that is PRESENTED,
 * not what it does.
 */
const DEFAULT_MAPPING: CsvMapping = {
  hasHeader: true,
  dateFormat: COMMON_DATE_FORMATS[0],
  signMode: 'signed',
  invertSign: false,
  decimalSeparator: undefined,
  thousandsSeparator: undefined,
  columns: { bookingDate: 0, amount: 1, description: 2 },
}

/** How many preview rows are drawn before the table says how many remain. */
const PREVIEW_ROW_LIMIT = 20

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
  // wide, instead of every statement line in the household.
  const existingLines = useAccountFingerprints(accountId || null)
  const [step, setStep] = useState<ImportStep>('file')
  const [mapping, setMapping] = useState<CsvMapping>(DEFAULT_MAPPING)
  const [appliedProfileName, setAppliedProfileName] = useState<string | null>(null)
  const [committing, setCommitting] = useState(false)
  const [commitError, setCommitError] = useState<string | null>(null)

  // Stable per (file, account) so a retry never creates a duplicate import.
  const reqIdRef = useRef<{ key: string; id: string } | null>(null)
  const reqKey = `${file.state.status === 'ready' ? file.state.hash : ''}:${accountId}`
  if (reqIdRef.current?.key !== reqKey) reqIdRef.current = { key: reqKey, id: crypto.randomUUID() }
  const clientRequestId = reqIdRef.current.id

  const accountList = (accounts.data ?? []).filter((a) => !a.is_archived)
  const account = accountList.find((a) => a.id === accountId) ?? null
  const hashCheck = useImportsWithHash(accountId || null, file.state.status === 'ready' ? file.state.hash : null)
  const repeatWarning = Boolean(hashCheck.data && hashCheck.data.length > 0)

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
    for (const line of existingLines.data?.rows ?? []) set.add(line.fingerprint)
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

  // The parser records its own ceiling as a file-level error; that row is the
  // truncation MARKER, not a bad row, so it is never counted as invalid.
  const realErrors = useMemo(
    () => (parsed?.errors ?? []).filter((error) => !isTruncationError(error, MAX_LINES)),
    [parsed],
  )

  const summary = useMemo(() => {
    if (!parsed || !dedup) return null
    return summarizeParsed({
      validLines: parsed.lines.length,
      errors: realErrors,
      duplicates: dedup.duplicateCount,
      willImport: dedup.newLines.length,
      maxLines: MAX_LINES,
    })
  }, [parsed, dedup, realErrors])

  const isCsv = file.state.status === 'ready' && file.state.format === 'csv'
  const money = (value: string) => formatMoney(value, account?.currency ?? 'RON', i18n.language)

  const onPickFile = (picked: File | null | undefined) => {
    if (!picked) return
    setCommitError(null)
    void file.process(picked, mapping.dateFormat)
  }

  const goAfterFile = () => {
    if (file.state.status !== 'ready') return
    if (file.state.format === 'csv') {
      if (mapping.delimiter == null) {
        setMapping((m) => ({ ...m, delimiter: file.state.status === 'ready' ? file.state.delimiter : undefined }))
      }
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

  return (
    <div className="flex flex-col gap-6">
      <BackLink to="/app/money/statements">{t('reconciliation:detail.back')}</BackLink>

      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{t('reconciliation:wizard.title')}</h1>
        <p className="max-w-prose text-sm text-ink-muted">{t('reconciliation:wizard.privacy')}</p>
      </header>

      <WizardStepper current={step} includeMapping={isCsv} />

      {step === 'file' && (
        <ImportFileStep
          accountId={accountId}
          accountOptions={accountList.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))}
          onAccountChange={setAccountId}
          fileState={file.state.status}
          fileName={file.state.status === 'ready' ? file.state.fileName : null}
          detectedFormat={file.state.status === 'ready' ? file.state.format : null}
          errorMessage={file.state.status === 'error' ? fileErrorMessage(file.state.code, t) : null}
          repeatWarning={repeatWarning}
          onPickFile={onPickFile}
          onCancel={file.cancel}
          onNext={goAfterFile}
        />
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

      {step === 'preview' && parsed && dedup && summary && account && (
        <ImportPreviewStep
          summary={summary}
          currency={account.currency}
          openingLabel={parsed.meta.openingBalance != null ? money(parsed.meta.openingBalance) : null}
          closingLabel={parsed.meta.closingBalance != null ? money(parsed.meta.closingBalance) : null}
          rows={dedup.newLines.slice(0, PREVIEW_ROW_LIMIT).map((line) => ({
            bookingLabel: formatIsoDate(line.bookingDate, i18n.language),
            description: line.description,
            amount: line.amount,
            amountLabel: money(line.amount),
          }))}
          shownRows={Math.min(PREVIEW_ROW_LIMIT, dedup.newLines.length)}
          isLiability={account.is_liability}
          errors={realErrors}
          fingerprintsTruncated={existingLines.data?.isTruncated ?? false}
          onBack={() => setStep(isCsv ? 'map' : 'file')}
          onNext={() => setStep('confirm')}
        />
      )}

      {step === 'confirm' && parsed && summary && account && (
        <ImportConfirmStep
          accountName={account.name}
          currency={account.currency}
          format={file.state.status === 'ready' ? file.state.format.toUpperCase() : ''}
          periodLabel={periodLabel(parsed.meta.periodStart, parsed.meta.periodEnd, i18n.language) ?? '—'}
          openingLabel={parsed.meta.openingBalance != null ? money(parsed.meta.openingBalance) : '—'}
          closingLabel={parsed.meta.closingBalance != null ? money(parsed.meta.closingBalance) : '—'}
          profileName={appliedProfileName}
          summary={summary}
          repeatWarning={repeatWarning}
          commitError={commitError}
          committing={committing}
          onBack={() => setStep('preview')}
          onConfirm={commit}
        />
      )}
    </div>
  )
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
    case 'empty':
      return t('reconciliation:errors.empty')
    default:
      return t('reconciliation:errors.generic')
  }
}
