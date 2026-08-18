import { useEffect, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { FileUp, Loader2, Upload, X } from 'lucide-react'
import { Alert, Badge, Button, Card, Select } from '@/components/ui'
import { describeSign } from '../parsers/normalize'
import {
  ACCEPTED_FILE_ACCEPT_ATTRIBUTE,
  IMPORT_STEPS,
  MAX_FILE_MEGABYTES,
  MAX_LINES,
  PREVIEW_CARDS_CLASS,
  PREVIEW_TABLE_CLASS,
} from '../statementsContract'
import type { ImportStep } from '../statementsContract'
import type { ParsedSummary } from '../statementsModel'

type RecT = TFunction<['common', 'navigation', 'errors', 'accessibility', 'reconciliation']>

/**
 * Premium 1.0 Gate 9b-b — the import wizard's steps, as PURE components.
 *
 * `StatementImportPage` keeps every hook, every mutation and every piece of
 * state; these draw a step and call back. That is what lets the dev preview
 * mount the REAL file, preview, duplicates and errors steps from fixtures,
 * with no worker, no file and no backend.
 *
 * Three things are load-bearing and must not drift:
 *
 *  1. **The limits come from the parser** (`statementsContract` re-exports
 *     them). The wizard never promises a ceiling the parser does not enforce.
 *  2. **Duplicates and invalid rows are different things.** A duplicate is a
 *     good row already stored; an invalid row is one the parser could not
 *     read. They are counted apart and never summed into one number.
 *  3. **A truncated parse is never presented as the whole file.** When the
 *     parser hit `MAX_LINES`, the preview says so before the counts.
 */

/* ------------------------------------------------------------------ stepper */

export interface WizardStepperProps {
  current: ImportStep
  /** The mapping step only exists for CSV — it is skipped, not disabled. */
  includeMapping: boolean
}

export function WizardStepper({ current, includeMapping }: WizardStepperProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const steps = IMPORT_STEPS.filter((step) => step !== 'map' || includeMapping)
  const currentIndex = steps.indexOf(current)

  return (
    <nav aria-label={t('reconciliation:wizard.stepsLabel')}>
      <ol className="flex flex-wrap gap-2">
        {steps.map((step, index) => {
          const state = index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'todo'
          return (
            <li
              key={step}
              aria-current={state === 'current' ? 'step' : undefined}
              className={
                'inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm ' +
                (state === 'todo' ? 'bg-surface-muted text-ink-muted' : 'bg-primary/10 text-primary')
              }
            >
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-current/20 text-xs font-semibold">
                {index + 1}
              </span>
              {t(`reconciliation:wizard.step.${step}` as 'reconciliation:wizard.step.file')}
              {/* The state in words too — the pill's colour is not the message. */}
              <span className="sr-only">
                {t(`reconciliation:wizard.stepState.${state}` as 'reconciliation:wizard.stepState.current')}
              </span>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/* --------------------------------------------------------------- file step */

export interface ImportFileStepProps {
  accountId: string
  accountOptions: { value: string; label: string }[]
  onAccountChange: (accountId: string) => void
  /** 'idle' | 'processing' | 'ready' | 'error' — the real file hook's states. */
  fileState: 'idle' | 'processing' | 'ready' | 'error'
  fileName: string | null
  detectedFormat: string | null
  errorMessage: string | null
  /** True when this exact file hash was already imported into this account. */
  repeatWarning: boolean
  onPickFile: (file: File | null | undefined) => void
  onCancel: () => void
  onNext: () => void
}

export function ImportFileStep({
  accountId,
  accountOptions,
  onAccountChange,
  fileState,
  fileName,
  detectedFormat,
  errorMessage,
  repeatWarning,
  onPickFile,
  onCancel,
  onNext,
}: ImportFileStepProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <StepCard heading={t('reconciliation:wizard.step.file')}>
      <Select
        label={t('reconciliation:wizard.account')}
        value={accountId}
        onChange={(event) => onAccountChange(event.target.value)}
        placeholder={t('reconciliation:wizard.selectAccount')}
        options={accountOptions}
      />

      {!accountId && <Alert tone="info">{t('reconciliation:wizard.needAccount')}</Alert>}

      <div
        className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border p-6 text-center"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          onPickFile(event.dataTransfer.files?.[0])
        }}
      >
        <FileUp className="h-8 w-8 text-ink-subtle" aria-hidden="true" />
        <p className="text-sm text-ink-muted">{t('reconciliation:wizard.dropHint')}</p>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_FILE_ACCEPT_ATTRIBUTE}
          className="sr-only"
          aria-label={t('reconciliation:wizard.chooseFile')}
          onChange={(event) => onPickFile(event.target.files?.[0])}
        />
        <Button
          variant="secondary"
          leadingIcon={<Upload className="h-5 w-5" aria-hidden="true" />}
          onClick={() => inputRef.current?.click()}
          disabled={!accountId}
        >
          {fileState === 'ready'
            ? t('reconciliation:wizard.chooseAnother')
            : t('reconciliation:wizard.chooseFile')}
        </Button>
        {/* The real limits, named — both are enforced by the parser itself. */}
        <ul className="flex flex-col gap-0.5 text-xs text-ink-subtle">
          <li>{t('reconciliation:wizard.formats')}</li>
          <li>{t('reconciliation:wizard.limitSize', { megabytes: MAX_FILE_MEGABYTES })}</li>
          <li>{t('reconciliation:wizard.limitLines', { count: MAX_LINES })}</li>
          <li>{t('reconciliation:wizard.privacy')}</li>
        </ul>
      </div>

      {fileState === 'processing' && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-md bg-surface-muted p-3"
        >
          <span className="inline-flex items-center gap-2 text-sm text-ink">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {t('reconciliation:wizard.processing')}
          </span>
          <Button variant="ghost" leadingIcon={<X className="h-4 w-4" aria-hidden="true" />} onClick={onCancel}>
            {t('reconciliation:wizard.cancel')}
          </Button>
        </div>
      )}

      {fileState === 'error' && errorMessage && <Alert tone="danger">{errorMessage}</Alert>}

      {fileState === 'ready' && (
        <div className="flex flex-col gap-2 rounded-md bg-surface-muted p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 truncate text-sm font-medium text-ink">{fileName}</span>
            {detectedFormat && (
              <Badge tone="neutral">
                {t('reconciliation:wizard.detectedFormat')}: {detectedFormat.toUpperCase()}
              </Badge>
            )}
          </div>
          {repeatWarning && <Alert tone="warning">{t('reconciliation:wizard.repeatWarning')}</Alert>}
        </div>
      )}

      <StepActions
        next={
          <Button onClick={onNext} disabled={fileState !== 'ready' || !accountId}>
            {t('reconciliation:wizard.next')}
          </Button>
        }
      />
    </StepCard>
  )
}

/* ------------------------------------------------------------ preview step */

export interface ImportPreviewStepProps {
  summary: ParsedSummary
  currency: string
  /** Localized already — this component never formats money itself. */
  openingLabel: string | null
  closingLabel: string | null
  rows: { bookingLabel: string; description: string; amount: string; amountLabel: string }[]
  /** How many rows the table shows out of `summary.willImport`. */
  shownRows: number
  isLiability: boolean
  /** Parse errors, minus the file-level truncation marker. */
  errors: { row: number; message: string }[]
  /** True when the account's stored fingerprints were capped (Gate 9b-a). */
  fingerprintsTruncated: boolean
  onBack: () => void
  onNext: () => void
}

export function ImportPreviewStep({
  summary,
  currency,
  openingLabel,
  closingLabel,
  rows,
  shownRows,
  isLiability,
  errors,
  fingerprintsTruncated,
  onBack,
  onNext,
}: ImportPreviewStepProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])

  return (
    <StepCard heading={t('reconciliation:preview.title')}>
      {/* Said BEFORE the counts: a truncated parse makes every count below a
          count of the first MAX_LINES rows, not of the file. */}
      {summary.truncatedByParser && (
        <Alert tone="warning">{t('reconciliation:preview.truncated', { count: MAX_LINES })}</Alert>
      )}
      {fingerprintsTruncated && <Alert tone="warning">{t('reconciliation:bounded.fingerprints')}</Alert>}

      <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Count label={t('reconciliation:preview.willImportLabel')} value={summary.willImport} strong />
        <Count label={t('reconciliation:preview.duplicates')} value={summary.duplicates} />
        <Count label={t('reconciliation:preview.invalid')} value={summary.invalidLines} tone={summary.invalidLines > 0 ? 'warning' : undefined} />
        <Count label={t('reconciliation:preview.seen')} value={summary.seenLines} />
      </dl>

      <p className="text-xs text-ink-subtle">{t('reconciliation:preview.countsExplain')}</p>

      {(openingLabel || closingLabel) && (
        <p className="text-sm text-ink-muted">
          {openingLabel && `${t('reconciliation:reconcile.opening')}: ${openingLabel}`}
          {openingLabel && closingLabel && ' · '}
          {closingLabel && `${t('reconciliation:reconcile.closing')}: ${closingLabel}`}
        </p>
      )}

      {/* The account's currency, stated — the importer never converts. */}
      <Alert tone="info">{t('reconciliation:preview.currencyNote', { currency })}</Alert>

      {summary.willImport === 0 ? (
        <Alert tone="info">{t('reconciliation:preview.noNew')}</Alert>
      ) : (
        <PreviewRows
          rows={rows}
          shownRows={shownRows}
          total={summary.willImport}
          isLiability={isLiability}
        />
      )}

      {errors.length > 0 && (
        <details className="rounded-md bg-surface-muted p-3">
          <summary className="cursor-pointer text-sm font-medium text-ink">
            {t('reconciliation:preview.invalidDetails', { count: errors.length })}
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {errors.slice(0, 8).map((error, index) => (
              <li key={`${error.row}-${index}`} className="text-xs text-ink-muted">
                {t('reconciliation:preview.errorRow', { row: error.row, message: error.message })}
              </li>
            ))}
          </ul>
          {errors.length > 8 && (
            <p className="mt-1 text-xs text-ink-subtle">
              {t('reconciliation:preview.moreErrors', { count: errors.length - 8 })}
            </p>
          )}
        </details>
      )}

      <StepActions
        back={
          <Button variant="secondary" onClick={onBack}>
            {t('reconciliation:wizard.back')}
          </Button>
        }
        next={
          <Button onClick={onNext} disabled={summary.willImport === 0}>
            {t('reconciliation:wizard.next')}
          </Button>
        }
      />
    </StepCard>
  )
}

interface PreviewRow {
  bookingLabel: string
  description: string
  amount: string
  amountLabel: string
}

/**
 * Gate 9b-b.1 — two shapes, because four columns do not fit on a phone.
 *
 * V1 rendered only the table, 32rem wide, inside a 390px viewport: Date and
 * Description were on screen while Direction and Amount were not, so the
 * reader could never see the row's financial meaning at once. A horizontal
 * scroller is an acceptable last resort for a wide table; it is not acceptable
 * for the AMOUNT, which is the point of the row.
 *
 * Below `sm` each row becomes a card carrying all four facts together. The DOM
 * order is the reading order in both shapes — no CSS `order` anywhere — and the
 * amount is `shrink-0`, so it is the description that truncates, never the
 * figure.
 */
function PreviewRows({
  rows,
  shownRows,
  total,
  isLiability,
}: {
  rows: PreviewRow[]
  shownRows: number
  total: number
  isLiability: boolean
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const kind = isLiability ? 'liability' : 'asset'

  return (
    <div className="flex flex-col gap-2">
      <PreviewCards rows={rows} kind={kind} />
      <PreviewTable rows={rows} kind={kind} />
      {total > shownRows && (
        <p className="text-xs text-ink-subtle">
          {t('reconciliation:preview.showingRows', { shown: shownRows, total })}
        </p>
      )}
    </div>
  )
}

/** Phone: one card per row, all four facts visible without scrolling. */
function PreviewCards({ rows, kind }: { rows: PreviewRow[]; kind: 'asset' | 'liability' }) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  return (
    <ul className={PREVIEW_CARDS_CLASS} aria-label={t('reconciliation:preview.tableCaption')}>
      {rows.map((row, index) => {
        const sign = describeSign(row.amount, kind)
        return (
          <li
            key={`${row.bookingLabel}-${index}`}
            className="flex flex-col gap-1 rounded-md border border-border/60 p-2"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 break-words text-sm text-ink">{row.description}</span>
              <span
                data-financial-field="amount"
                className={
                  'shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums ' +
                  (row.amount.startsWith('-') ? 'text-ink' : 'text-positive')
                }
              >
                {row.amountLabel}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span data-financial-field="date" className="text-xs tabular-nums text-ink-muted">
                {row.bookingLabel}
              </span>
              <span data-financial-field="direction" className="shrink-0">
                <Badge tone={sign.direction === 'in' ? 'positive' : 'neutral'}>
                  {directionLabel(sign, t)}
                </Badge>
              </span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Tablet and desktop: the real table, in a keyboard-reachable scroller. */
function PreviewTable({ rows, kind }: { rows: PreviewRow[]; kind: 'asset' | 'liability' }) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  return (
    /* The scroller must be reachable by keyboard as well as by touch — a
       scrollable region with no focusable content is unreachable without a
       pointer (axe `scrollable-region-focusable`). */
    <div
      className={`${PREVIEW_TABLE_CLASS} overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`}
      tabIndex={0}
      role="region"
      aria-label={t('reconciliation:preview.tableCaption')}
    >
      <table className="w-full min-w-[32rem] text-sm">
        <caption className="sr-only">{t('reconciliation:preview.tableCaption')}</caption>
        <thead>
          <tr className="border-b border-border text-start text-ink-muted">
            <th scope="col" className="py-2 pe-3 text-start font-medium">
              {t('reconciliation:preview.colDate')}
            </th>
            <th scope="col" className="py-2 pe-3 text-start font-medium">
              {t('reconciliation:preview.colDescription')}
            </th>
            <th scope="col" className="py-2 pe-3 text-start font-medium">
              {t('reconciliation:preview.colDirection')}
            </th>
            <th scope="col" className="py-2 text-end font-medium">
              {t('reconciliation:preview.colAmount')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const sign = describeSign(row.amount, kind)
            return (
              <tr key={`${row.bookingLabel}-${index}`} className="border-b border-border/60 last:border-0">
                <td className="py-2 pe-3 whitespace-nowrap tabular-nums text-ink">{row.bookingLabel}</td>
                <td className="py-2 pe-3 text-ink">{row.description}</td>
                <td className="py-2 pe-3">
                  <Badge tone={sign.direction === 'in' ? 'positive' : 'neutral'}>
                    {directionLabel(sign, t)}
                  </Badge>
                </td>
                <td
                  className={
                    'py-2 text-end whitespace-nowrap tabular-nums ' +
                    (row.amount.startsWith('-') ? 'text-ink' : 'text-positive')
                  }
                >
                  {row.amountLabel}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function directionLabel(sign: ReturnType<typeof describeSign>, t: RecT): string {
  if (sign.direction === 'zero') return '—'
  if (sign.debtEffect) {
    return t(sign.debtEffect === 'decrease' ? 'reconciliation:preview.debtDown' : 'reconciliation:preview.debtUp')
  }
  return t(sign.direction === 'in' ? 'reconciliation:preview.in' : 'reconciliation:preview.out')
}

/* ------------------------------------------------------------ confirm step */

export interface ImportConfirmStepProps {
  accountName: string
  currency: string
  format: string
  periodLabel: string
  openingLabel: string
  closingLabel: string
  profileName: string | null
  summary: ParsedSummary
  repeatWarning: boolean
  commitError: string | null
  committing: boolean
  onBack: () => void
  onConfirm: () => void
}

export function ImportConfirmStep({
  accountName,
  currency,
  format,
  periodLabel,
  openingLabel,
  closingLabel,
  profileName,
  summary,
  repeatWarning,
  commitError,
  committing,
  onBack,
  onConfirm,
}: ImportConfirmStepProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])

  return (
    <StepCard heading={t('reconciliation:confirm.title')}>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <SummaryRow label={t('reconciliation:confirm.account')} value={accountName} />
        <SummaryRow label={t('reconciliation:confirm.currency')} value={currency} />
        <SummaryRow label={t('reconciliation:confirm.format')} value={format} />
        <SummaryRow label={t('reconciliation:confirm.period')} value={periodLabel} />
        <SummaryRow label={t('reconciliation:confirm.opening')} value={openingLabel} />
        <SummaryRow label={t('reconciliation:confirm.closing')} value={closingLabel} />
        <SummaryRow label={t('reconciliation:confirm.totalLines')} value={String(summary.seenLines)} />
        <SummaryRow label={t('reconciliation:confirm.validLines')} value={String(summary.validLines)} />
        <SummaryRow label={t('reconciliation:confirm.duplicates')} value={String(summary.duplicates)} />
        <SummaryRow label={t('reconciliation:confirm.invalidLines')} value={String(summary.invalidLines)} />
        <SummaryRow label={t('reconciliation:confirm.profile')} value={profileName ?? t('reconciliation:confirm.noProfile')} />
        <SummaryRow label={t('reconciliation:confirm.willImport')} value={String(summary.willImport)} strong />
      </dl>

      {summary.truncatedByParser && (
        <Alert tone="warning">{t('reconciliation:preview.truncated', { count: MAX_LINES })}</Alert>
      )}
      {summary.invalidLines > 0 && (
        <Alert tone="warning">{t('reconciliation:confirm.warnings', { count: summary.invalidLines })}</Alert>
      )}
      {repeatWarning && <Alert tone="warning">{t('reconciliation:wizard.repeatWarning')}</Alert>}
      <Alert tone="info">{t('reconciliation:confirm.rawNotUploaded')}</Alert>

      {commitError && <Alert tone="danger">{commitError}</Alert>}

      <StepActions
        back={
          <Button variant="secondary" onClick={onBack} disabled={committing}>
            {t('reconciliation:confirm.back')}
          </Button>
        }
        next={
          <Button onClick={onConfirm} loading={committing} disabled={summary.willImport === 0 || committing}>
            {commitError ? t('reconciliation:confirm.retry') : t('reconciliation:confirm.confirm')}
          </Button>
        }
      />
    </StepCard>
  )
}

/* -------------------------------------------------------------- primitives */

/**
 * Every step is one card with one `h2`, and the card takes focus when the step
 * changes so a screen reader and a keyboard both land on the new content
 * instead of at the top of the document.
 */
function StepCard({ heading, children }: { heading: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  useStepFocus(ref)
  return (
    <Card elevation="plain" className="flex flex-col gap-4 p-4">
      <section ref={ref} tabIndex={-1} className="flex flex-col gap-4 outline-none" aria-label={heading}>
        <h2 className="text-lg font-semibold text-ink">{heading}</h2>
        {children}
      </section>
    </Card>
  )
}

/** Moves focus to the newly mounted step. Each step mounts a fresh `StepCard`,
 *  so "on mount" is exactly "on step change". */
function useStepFocus(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    ref.current?.focus()
  }, [ref])
}

/** Back on the start, forward on the end — the same order on every step, so
 *  the primary action never moves under the user's thumb. */
function StepActions({ back, next }: { back?: ReactNode; next: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      {back ?? <span />}
      {next}
    </div>
  )
}

function Count({
  label,
  value,
  strong,
  tone,
}: {
  label: string
  value: number
  strong?: boolean
  tone?: 'warning'
}) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md bg-surface-muted px-3 py-2">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd
        className={
          'tabular-nums ' +
          (strong ? 'text-lg font-semibold ' : 'text-base ') +
          (tone === 'warning' ? 'text-warning' : 'text-ink')
        }
      >
        {value}
      </dd>
    </div>
  )
}

function SummaryRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-md bg-surface-muted px-3 py-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd className={'min-w-0 truncate text-end ' + (strong ? 'font-semibold text-ink' : 'text-ink')}>
        {value}
      </dd>
    </div>
  )
}
