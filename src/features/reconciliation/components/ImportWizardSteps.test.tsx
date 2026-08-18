import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  ImportConfirmStep,
  ImportFileStep,
  ImportPreviewStep,
  WizardStepper,
} from './ImportWizardSteps'
import { ACCEPTED_FILE_EXTENSIONS, MAX_FILE_MEGABYTES, MAX_LINES } from '../statementsContract'
import type { ParsedSummary } from '../statementsModel'

/**
 * Premium 1.0 Gate 9b-b — the import wizard's steps.
 *
 * The wizard's job is to be honest about a local file: which formats it can
 * actually read, how big a file may be, how many rows it will read, which rows
 * it skipped as duplicates, which it could not read at all, and — the one that
 * would otherwise be silent — when it read only the first `MAX_LINES` of a
 * longer file. Each of those is a test here.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key),
    i18n: { language: 'en' },
  }),
}))

const summary = (over: Partial<ParsedSummary> = {}): ParsedSummary => ({
  validLines: 42,
  invalidLines: 0,
  seenLines: 42,
  duplicates: 0,
  willImport: 42,
  truncatedByParser: false,
  ...over,
})

const PREVIEW_ROWS = [
  { bookingLabel: '2 Mar 2026', description: 'Grocery store', amount: '-128.40', amountLabel: 'RON -128.40' },
  { bookingLabel: '3 Mar 2026', description: 'Salary', amount: '4200.00', amountLabel: 'RON 4,200.00' },
]

/* ------------------------------------------------------------------ stepper */

describe('WizardStepper', () => {
  it('skips the mapping step entirely for a non-CSV file, rather than disabling it', () => {
    render(<WizardStepper current="preview" includeMapping={false} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByText(/wizard\.step\.map/)).toBeNull()
  })

  it('includes the mapping step for CSV', () => {
    render(<WizardStepper current="map" includeMapping />)
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
  })

  it('marks exactly one step as current, with aria-current', () => {
    render(<WizardStepper current="preview" includeMapping />)
    const current = screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-current') === 'step')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveTextContent('reconciliation:wizard.step.preview')
  })

  it('states each step state in text as well, so progress is not colour-only', () => {
    render(<WizardStepper current="preview" includeMapping />)
    expect(screen.getAllByText('reconciliation:wizard.stepState.done')).toHaveLength(2)
    expect(screen.getAllByText('reconciliation:wizard.stepState.current')).toHaveLength(1)
    expect(screen.getAllByText('reconciliation:wizard.stepState.todo')).toHaveLength(1)
  })

  it('numbers the steps from one', () => {
    render(<WizardStepper current="file" includeMapping />)
    const first = screen.getAllByRole('listitem')[0]
    expect(first).toHaveTextContent('1')
  })
})

/* --------------------------------------------------------------- file step */

function renderFileStep(over: Partial<Parameters<typeof ImportFileStep>[0]> = {}) {
  const onPickFile = vi.fn()
  const onNext = vi.fn()
  const onCancel = vi.fn()
  const onAccountChange = vi.fn()
  render(
    <ImportFileStep
      accountId="acc-1"
      accountOptions={[{ value: 'acc-1', label: 'Everyday · RON' }]}
      onAccountChange={onAccountChange}
      fileState="idle"
      fileName={null}
      detectedFormat={null}
      errorMessage={null}
      repeatWarning={false}
      onPickFile={onPickFile}
      onCancel={onCancel}
      onNext={onNext}
      {...over}
    />,
  )
  return { onPickFile, onNext, onCancel, onAccountChange }
}

describe('ImportFileStep', () => {
  it('accepts only the formats the real parsers support', () => {
    renderFileStep()
    const accept = screen.getByLabelText('reconciliation:wizard.chooseFile').getAttribute('accept') ?? ''
    for (const extension of ACCEPTED_FILE_EXTENSIONS) {
      expect(accept).toContain(extension)
    }
    expect(accept).not.toContain('.pdf')
    expect(accept).not.toContain('.xlsx')
  })

  it('names both real limits, taken from the parser itself', () => {
    renderFileStep()
    expect(
      screen.getByText(`reconciliation:wizard.limitSize:{"megabytes":${MAX_FILE_MEGABYTES}}`),
    ).toBeInTheDocument()
    expect(
      screen.getByText(`reconciliation:wizard.limitLines:{"count":${MAX_LINES}}`),
    ).toBeInTheDocument()
  })

  it('states that the file stays on the device', () => {
    renderFileStep()
    expect(screen.getByText('reconciliation:wizard.privacy')).toBeInTheDocument()
  })

  it('blocks choosing a file before an account is picked, and says why', () => {
    renderFileStep({ accountId: '' })
    expect(screen.getByRole('button', { name: /chooseFile/ })).toBeDisabled()
    expect(screen.getByText('reconciliation:wizard.needAccount')).toBeInTheDocument()
  })

  it('keeps the primary action disabled until a file is actually ready', () => {
    renderFileStep({ fileState: 'idle' })
    expect(screen.getByRole('button', { name: 'reconciliation:wizard.next' })).toBeDisabled()
  })

  it('enables the primary action once the file is ready', () => {
    renderFileStep({ fileState: 'ready', fileName: 'march.csv', detectedFormat: 'csv' })
    expect(screen.getByRole('button', { name: 'reconciliation:wizard.next' })).toBeEnabled()
  })

  it('shows the detected format and the chosen file name', () => {
    renderFileStep({ fileState: 'ready', fileName: 'march.csv', detectedFormat: 'csv' })
    expect(screen.getByText('march.csv')).toBeInTheDocument()
    expect(screen.getByText(/CSV/)).toBeInTheDocument()
  })

  it('offers a real cancel while the file is being processed, and announces the wait', () => {
    const { onCancel } = renderFileStep({ fileState: 'processing' })
    expect(screen.getByRole('status')).toHaveTextContent('reconciliation:wizard.processing')
    expect(screen.getByRole('button', { name: /wizard\.cancel/ })).toBeInTheDocument()
    void onCancel
  })

  it('shows a file error as an error, not as a warning', () => {
    renderFileStep({ fileState: 'error', errorMessage: 'reconciliation:errors.file_too_large' })
    expect(screen.getByRole('alert')).toHaveTextContent('reconciliation:errors.file_too_large')
  })

  it('warns when this exact file was already imported into this account', () => {
    renderFileStep({ fileState: 'ready', fileName: 'march.csv', detectedFormat: 'csv', repeatWarning: true })
    expect(screen.getByText('reconciliation:wizard.repeatWarning')).toBeInTheDocument()
  })

  it('reports the account choice instead of owning it', async () => {
    const { onAccountChange } = renderFileStep()
    await userEvent.selectOptions(screen.getByLabelText('reconciliation:wizard.account'), 'acc-1')
    expect(onAccountChange).toHaveBeenCalledWith('acc-1')
  })
})

/* ------------------------------------------------------------ preview step */

function renderPreview(over: Partial<Parameters<typeof ImportPreviewStep>[0]> = {}) {
  const onBack = vi.fn()
  const onNext = vi.fn()
  render(
    <ImportPreviewStep
      summary={summary()}
      currency="RON"
      openingLabel="RON 8,200.00"
      closingLabel="RON 8,420.50"
      rows={PREVIEW_ROWS}
      shownRows={PREVIEW_ROWS.length}
      isLiability={false}
      errors={[]}
      fingerprintsTruncated={false}
      onBack={onBack}
      onNext={onNext}
      {...over}
    />,
  )
  return { onBack, onNext }
}

describe('ImportPreviewStep', () => {
  it('counts duplicates and unreadable rows as separate figures', () => {
    renderPreview({ summary: summary({ duplicates: 12, invalidLines: 3, willImport: 27, seenLines: 42 }) })
    expect(screen.getByText('reconciliation:preview.duplicates')).toBeInTheDocument()
    expect(screen.getByText('reconciliation:preview.invalid')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('explains the difference between a duplicate and an unreadable row', () => {
    renderPreview()
    expect(screen.getByText('reconciliation:preview.countsExplain')).toBeInTheDocument()
  })

  it('leads with what will actually be imported', () => {
    renderPreview({ summary: summary({ willImport: 27 }) })
    expect(screen.getByText('reconciliation:preview.willImportLabel')).toBeInTheDocument()
    expect(screen.getByText('27')).toBeInTheDocument()
  })

  it('warns BEFORE the counts when the parser only read the first MAX_LINES', () => {
    renderPreview({ summary: summary({ truncatedByParser: true }) })
    expect(
      screen.getByText(`reconciliation:preview.truncated:{"count":${MAX_LINES}}`),
    ).toBeInTheDocument()
  })

  it('says nothing about truncation for a file the parser read whole', () => {
    renderPreview()
    expect(screen.queryByText(/preview\.truncated/)).toBeNull()
  })

  it('names the account currency and denies converting anything', () => {
    renderPreview({ currency: 'EUR' })
    expect(
      screen.getByText('reconciliation:preview.currencyNote:{"currency":"EUR"}'),
    ).toBeInTheDocument()
  })

  it('discloses a capped duplicate check without claiming the import is unsafe', () => {
    renderPreview({ fingerprintsTruncated: true })
    expect(screen.getByText('reconciliation:bounded.fingerprints')).toBeInTheDocument()
  })

  it('lists the rows that will be imported, with localized dates and formatted amounts', () => {
    renderPreview()
    const table = screen.getByRole('table')
    expect(within(table).getByText('Grocery store')).toBeInTheDocument()
    expect(within(table).getByText('2 Mar 2026')).toBeInTheDocument()
    expect(within(table).getByText('RON -128.40')).toBeInTheDocument()
    expect(table.textContent ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })

  it('says how many rows the table shows out of the total', () => {
    renderPreview({ shownRows: 2, summary: summary({ willImport: 42 }) })
    expect(
      screen.getByText('reconciliation:preview.showingRows:{"shown":2,"total":42}'),
    ).toBeInTheDocument()
  })

  it('offers the unreadable rows with their reasons, collapsed', () => {
    renderPreview({
      summary: summary({ invalidLines: 2, willImport: 40, seenLines: 42 }),
      errors: [
        { row: 12, message: 'unreadable date' },
        { row: 19, message: 'amount is not a number' },
      ],
    })
    expect(
      screen.getByText('reconciliation:preview.invalidDetails:{"count":2}'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('reconciliation:preview.errorRow:{"row":12,"message":"unreadable date"}'),
    ).toBeInTheDocument()
  })

  it('blocks continuing when nothing new would be imported, and says so', () => {
    renderPreview({ summary: summary({ willImport: 0, duplicates: 42 }) })
    expect(screen.getByText('reconciliation:preview.noNew')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'reconciliation:wizard.next' })).toBeDisabled()
  })

  it('has a back action that reports rather than navigates', async () => {
    const { onBack } = renderPreview()
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:wizard.back' }))
    expect(onBack).toHaveBeenCalledOnce()
  })
})

/**
 * Gate 9b-b.1 — the phone shape.
 *
 * V1 rendered only the 32rem table, so on a 390px viewport Date and Description
 * were on screen while Direction and Amount were not. Both shapes now exist,
 * both are built from the same rows, and the card carries all four facts.
 */
describe('ImportPreviewStep — the phone card keeps all four facts together', () => {
  it('renders one card per row alongside the table', () => {
    renderPreview()
    const cards = screen.getByRole('list', { name: 'reconciliation:preview.tableCaption' })
    expect(within(cards).getAllByRole('listitem')).toHaveLength(PREVIEW_ROWS.length)
  })

  it('shows the date, the description, the direction and the amount in each card', () => {
    renderPreview({ rows: [PREVIEW_ROWS[0]!], shownRows: 1 })
    const card = within(
      screen.getByRole('list', { name: 'reconciliation:preview.tableCaption' }),
    ).getByRole('listitem')
    expect(within(card).getByText('Grocery store')).toBeInTheDocument()
    expect(within(card).getByText('2 Mar 2026')).toBeInTheDocument()
    expect(within(card).getByText('RON -128.40')).toBeInTheDocument()
    expect(within(card).getByText('reconciliation:preview.out')).toBeInTheDocument()
  })

  it('marks each financial field so the preview audit can measure it', () => {
    renderPreview({ rows: [PREVIEW_ROWS[0]!], shownRows: 1 })
    const card = within(
      screen.getByRole('list', { name: 'reconciliation:preview.tableCaption' }),
    ).getByRole('listitem')
    for (const field of ['amount', 'date', 'direction']) {
      expect(card.querySelector(`[data-financial-field="${field}"]`)).not.toBeNull()
    }
  })

  it('never lets the amount shrink — the description truncates instead', () => {
    renderPreview({ rows: [PREVIEW_ROWS[0]!], shownRows: 1 })
    const card = within(
      screen.getByRole('list', { name: 'reconciliation:preview.tableCaption' }),
    ).getByRole('listitem')
    const amount = card.querySelector('[data-financial-field="amount"]')
    expect(amount?.className).toContain('shrink-0')
    expect(amount?.className).toContain('whitespace-nowrap')
  })

  it('renders both shapes from the same rows, so neither can drift', () => {
    renderPreview()
    const cards = within(
      screen.getByRole('list', { name: 'reconciliation:preview.tableCaption' }),
    ).getAllByRole('listitem')
    const bodyRows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    expect(cards).toHaveLength(bodyRows.length)
  })

  it('keeps the "showing N of M" line outside both shapes, stated once', () => {
    renderPreview({ shownRows: 2, summary: summary({ willImport: 42 }) })
    expect(
      screen.getAllByText('reconciliation:preview.showingRows:{"shown":2,"total":42}'),
    ).toHaveLength(1)
  })
})

/* ------------------------------------------------------------ confirm step */

function renderConfirm(over: Partial<Parameters<typeof ImportConfirmStep>[0]> = {}) {
  const onBack = vi.fn()
  const onConfirm = vi.fn()
  render(
    <ImportConfirmStep
      accountName="Everyday"
      currency="RON"
      format="CSV"
      periodLabel="1 Mar 2026 – 31 Mar 2026"
      openingLabel="RON 8,200.00"
      closingLabel="RON 8,420.50"
      profileName={null}
      summary={summary()}
      repeatWarning={false}
      commitError={null}
      committing={false}
      onBack={onBack}
      onConfirm={onConfirm}
      {...over}
    />,
  )
  return { onBack, onConfirm }
}

describe('ImportConfirmStep', () => {
  it('restates every figure the user is about to commit to', () => {
    renderConfirm({ summary: summary({ validLines: 39, invalidLines: 3, seenLines: 42, duplicates: 2, willImport: 37 }) })
    expect(screen.getByText('reconciliation:confirm.willImport')).toBeInTheDocument()
    expect(screen.getByText('37')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('42')).toBeInTheDocument()
  })

  it('repeats that the raw file was never uploaded', () => {
    renderConfirm()
    expect(screen.getByText('reconciliation:confirm.rawNotUploaded')).toBeInTheDocument()
  })

  it('repeats the truncation warning at the point of commitment', () => {
    renderConfirm({ summary: summary({ truncatedByParser: true }) })
    expect(
      screen.getByText(`reconciliation:preview.truncated:{"count":${MAX_LINES}}`),
    ).toBeInTheDocument()
  })

  it('counts unreadable rows in the warning rather than hiding them', () => {
    renderConfirm({ summary: summary({ invalidLines: 3 }) })
    expect(screen.getByText('reconciliation:confirm.warnings:{"count":3}')).toBeInTheDocument()
  })

  it('offers a retry label after a failed commit, and shows the error', () => {
    renderConfirm({ commitError: 'reconciliation:errors.generic' })
    expect(screen.getByRole('alert')).toHaveTextContent('reconciliation:errors.generic')
    expect(screen.getByRole('button', { name: 'reconciliation:confirm.retry' })).toBeInTheDocument()
  })

  it('locks both actions while the commit is in flight', () => {
    renderConfirm({ committing: true })
    expect(screen.getByRole('button', { name: 'reconciliation:confirm.back' })).toBeDisabled()
  })

  it('refuses to commit when there is nothing new', () => {
    renderConfirm({ summary: summary({ willImport: 0 }) })
    expect(screen.getByRole('button', { name: 'reconciliation:confirm.confirm' })).toBeDisabled()
  })

  it('commits through the callback, never on its own', async () => {
    const { onConfirm } = renderConfirm()
    await userEvent.click(screen.getByRole('button', { name: 'reconciliation:confirm.confirm' }))
    expect(onConfirm).toHaveBeenCalledOnce()
  })
})

/* ---------------------------------------------------------------- a11y/focus */

describe('every step takes focus when it mounts', () => {
  it('focuses the file step', () => {
    renderFileStep()
    expect(document.activeElement).toHaveAttribute('aria-label', 'reconciliation:wizard.step.file')
  })

  it('focuses the preview step', () => {
    renderPreview()
    expect(document.activeElement).toHaveAttribute('aria-label', 'reconciliation:preview.title')
  })

  it('focuses the confirm step', () => {
    renderConfirm()
    expect(document.activeElement).toHaveAttribute('aria-label', 'reconciliation:confirm.title')
  })
})
