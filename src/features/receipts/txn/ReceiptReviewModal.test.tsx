import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { ToastProvider } from '@/components/ui'
import type { AccountView, CategoryView } from '@/features/finance/model'
import type { FxRateProvider } from '@/features/fx/fxService'
import type { ReceiptOcrResult } from '../ocr/ocrTypes'
import { ReceiptReviewModal } from './ReceiptReviewModal'
import type { RecordReceiptInput, RecordReceiptResult } from './receiptTransactionService'

// The modal injects recordFn, so the real hook never runs; keep it inert.
vi.mock('./useReceiptTransactions', () => ({ useRecordReceiptExpense: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
// The possible-duplicate warning queries Supabase; stub a chainable no-op.
vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ returns: () => Promise.resolve({ data: [], error: null }) }) }) }) }) }) }),
}))

const gate = vi.hoisted(() => ({
  checkActiveCount: vi.fn(() => true),
  handleError: vi.fn(() => false),
  dialogProps: null as Record<string, unknown> | null,
}))
vi.mock('@/features/billing/usePlanLimitGate', () => ({
  usePlanLimitGate: () => gate,
}))
vi.mock('@/features/billing/components/PlanLimitDialog', () => ({
  PlanLimitDialog: (props: { feature: string }) => <div data-testid="plan-limit-dialog">{props.feature}</div>,
}))

const mockUseProfile = vi.fn<() => { data: { timezone: string } | undefined; isLoading: boolean }>(() => ({ data: { timezone: 'UTC' }, isLoading: false }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

beforeEach(() => {
  gate.checkActiveCount.mockReset().mockReturnValue(true)
  gate.handleError.mockReset().mockReturnValue(false)
  gate.dialogProps = null
  mockUseProfile.mockReset().mockReturnValue({ data: { timezone: 'UTC' }, isLoading: false })
})

const ev = { line: 0, lineText: 'x', rule: 'r' }
function draft(): ReceiptOcrResult {
  return {
    engine: 'tesseract-local', selectedLanguage: 'ro', effectiveLanguages: ['ron'], direction: 'ltr',
    merchant: { value: 'Cafe', confidence: 0.7, evidence: [ev], reason: '', source: 'printed' },
    total: { value: { amount: '123.45', rawText: '123,45', currency: 'MDL', confidence: 0.9, evidence: ev }, confidence: 0.9, evidence: [ev], reason: '', source: 'printed' },
    currency: { value: 'MDL', confidence: 0.9, evidence: [ev], reason: '', source: 'printed' },
    taxes: [], items: [{ description: { value: 'Coffee', confidence: 0.6, evidence: [ev], reason: '', source: 'printed' }, total: { amount: '123.45', rawText: '123.45', confidence: 0.6, evidence: ev } }],
    rawText: 'Cafe\nTOTAL 123,45 MDL', overallConfidence: 0.8, warnings: [],
  }
}
const account: AccountView = { id: 'acc-mdl', name: 'Cash', type: 'cash', currency: 'MDL', initial_balance: '0', institution: null, include_in_net_worth: true, is_liability: false, available_for_spending: true, is_archived: false, balance: '0', overdraft_limit: null }
const category: CategoryView = { id: 'cat', key: 'groceries', name: null, kind: 'expense', is_default: true, is_essential: false, is_archived: false }

function renderModal(recordFn: (i: RecordReceiptInput) => Promise<RecordReceiptResult>, onSaved = vi.fn()) {
  return render(
    <ToastProvider dismissLabel="close">
      <ReceiptReviewModal open onClose={vi.fn()} draft={draft()} imageSha256={'a'.repeat(64)} householdId="hh" accounts={[account]} categories={[category]} baseCurrency="MDL" profileCurrency="MDL" onSaved={onSaved} makeRequestId={() => 'req-1'} recordFn={recordFn} />
    </ToastProvider>,
  )
}

async function walkToConfirm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: i18n.t('common:next') })) // receipt → accounting
  await user.selectOptions(screen.getByTestId('receipt-account'), 'acc-mdl')
  await user.click(screen.getByRole('button', { name: i18n.t('common:next') })) // accounting → confirm
}

beforeAll(async () => { await i18n.changeLanguage('en') })

describe('ReceiptReviewModal', () => {
  it('saves nothing until confirm, then records a same-currency (identity) expense', async () => {
    const user = userEvent.setup()
    const calls: RecordReceiptInput[] = []
    const recordFn = vi.fn(async (i: RecordReceiptInput) => { calls.push(i); return { receiptId: 'r1', transactionId: 't1', duplicate: 'none' as const } })
    const onSaved = vi.fn()
    renderModal(recordFn, onSaved)

    // On the review step, nothing has been saved.
    expect(recordFn).not.toHaveBeenCalled()
    await walkToConfirm(user)
    expect(recordFn).not.toHaveBeenCalled() // still nothing on step change

    await user.click(screen.getByTestId('receipt-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('r1'))
    expect(calls).toHaveLength(1)
    const input = calls[0]!
    expect(input.charge.origin).toBe('IDENTITY')
    expect(input.charge.chargeAmount).toBe('123.45')
    expect(input.receiptCurrency).toBe('MDL')
    expect(input.accountDecimals).toBe(2)
    expect(input.possibleDuplicateConfirmed).toBe(false)
    expect(input.contentFingerprint).toContain('|MDL|123.45')
    expect(input.items).toHaveLength(1)
  })

  it('blocks a double submit', async () => {
    const user = userEvent.setup()
    let resolve!: (v: RecordReceiptResult) => void
    const recordFn = vi.fn(() => new Promise<RecordReceiptResult>((r) => { resolve = r }))
    renderModal(recordFn)
    await walkToConfirm(user)
    await user.click(screen.getByTestId('receipt-save'))
    await user.click(screen.getByTestId('receipt-save')) // second click while pending
    expect(recordFn).toHaveBeenCalledTimes(1)
    resolve({ receiptId: 'r', transactionId: 't', duplicate: 'none' })
  })

  it('requires explicit confirmation for a possible duplicate, then re-saves confirmed', async () => {
    const user = userEvent.setup()
    const calls: RecordReceiptInput[] = []
    const recordFn = vi.fn(async (i: RecordReceiptInput) => {
      calls.push(i)
      if (!i.possibleDuplicateConfirmed) throw new Error('possible_duplicate_requires_confirmation')
      return { receiptId: 'r1', transactionId: 't1', duplicate: 'none' as const }
    })
    renderModal(recordFn)
    await walkToConfirm(user)
    await user.click(screen.getByTestId('receipt-save'))
    await waitFor(() => expect(screen.getByTestId('receipt-save-anyway')).toBeInTheDocument())
    await user.click(screen.getByTestId('receipt-save-anyway'))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[0]!.possibleDuplicateConfirmed).toBe(false)
    expect(calls[1]!.possibleDuplicateConfirmed).toBe(true)
  })

  it('keeps the receipt→account and account→base conversions separate (EUR→USD→MDL)', async () => {
    const user = userEvent.setup()
    // Two DISTINCT rates: EUR→USD for the charge, USD→MDL for the base snapshot.
    const fx: FxRateProvider = {
      async lookup(input) {
        if (input.base === 'EUR' && input.quote === 'USD') return { status: 'ok', rate: '1.08', base: 'EUR', quote: 'USD', source: 'ECB', rateKind: 'official_reference', requestedDate: input.date, effectiveDate: input.date, staleDays: 0, isReference: true, fxRateId: 'fx-eurusd', provider: 'frankfurter:ECB', warnings: [] }
        if (input.base === 'USD' && input.quote === 'MDL') return { status: 'ok', rate: '17.60', base: 'USD', quote: 'MDL', source: 'ECB', rateKind: 'official_reference', requestedDate: input.date, effectiveDate: input.date, staleDays: 0, isReference: true, fxRateId: 'fx-usdmdl', provider: 'frankfurter:ECB', warnings: [] }
        return { status: 'missing_rate', base: input.base, quote: input.quote, source: 'FRANKFURTER_BLEND', requestedDate: input.date }
      },
    }
    const eurDraft: ReceiptOcrResult = { ...draft(), currency: { value: 'EUR', confidence: 0.9, evidence: [ev], reason: '', source: 'printed' }, total: { value: { amount: '100.00', rawText: '100', currency: 'EUR', confidence: 0.9, evidence: ev }, confidence: 0.9, evidence: [ev], reason: '', source: 'printed' }, items: [] }
    const usd: AccountView = { ...account, id: 'acc-usd', currency: 'USD' }
    const calls: RecordReceiptInput[] = []
    const recordFn = vi.fn(async (i: RecordReceiptInput) => { calls.push(i); return { receiptId: 'r1', transactionId: 't1', duplicate: 'none' as const } })
    render(
      <ToastProvider dismissLabel="close">
        <ReceiptReviewModal open onClose={vi.fn()} draft={eurDraft} imageSha256={'a'.repeat(64)} householdId="hh" accounts={[usd]} categories={[category]} baseCurrency="MDL" profileCurrency="EUR" onSaved={vi.fn()} makeRequestId={() => 'req-1'} fxProvider={fx} recordFn={recordFn} />
      </ToastProvider>,
    )
    await user.click(screen.getByRole('button', { name: i18n.t('common:next') }))
    await user.selectOptions(screen.getByTestId('receipt-account'), 'acc-usd')
    await user.click(screen.getByRole('button', { name: i18n.t('common:next') }))
    // Both selectors resolve their reference rate; save then becomes enabled.
    await waitFor(() => expect(screen.getByTestId('receipt-save')).toBeEnabled())
    await user.click(screen.getByTestId('receipt-save'))
    await waitFor(() => expect(calls).toHaveLength(1))
    const i0 = calls[0]!
    // receipt → account (EUR→USD): the account charge.
    expect(i0.receiptCurrency).toBe('EUR')
    expect(i0.receiptTotal).toBe('100.00')
    expect(i0.charge.chargeAmount).toBe('108') // engine trims trailing zeros; the DB compares numerically
    expect(i0.charge.origin).toBe('ECB')
    expect(i0.charge.fxRateId).toBe('fx-eurusd')
    // account → base (USD→MDL): kept SEPARATE, a different snapshot.
    expect(i0.baseRate).toBe('17.60')
    expect(i0.baseRateOrigin).toBe('ECB')
    expect(i0.baseFxRateId).toBe('fx-usdmdl')
    expect(i0.charge.fxRateId).not.toBe(i0.baseFxRateId)
  })
})

describe('ReceiptReviewModal — entitlement limit gate (6A.3b, receipt OCR)', () => {
  it('never runs a client-side pre-check — checkActiveCount is never called for receipt OCR', async () => {
    const user = userEvent.setup()
    const recordFn = vi.fn(async () => ({ receiptId: 'r1', transactionId: 't1', duplicate: 'none' as const }))
    renderModal(recordFn)
    await walkToConfirm(user)
    await user.click(screen.getByTestId('receipt-save'))
    await waitFor(() => expect(recordFn).toHaveBeenCalled())

    expect(gate.checkActiveCount).not.toHaveBeenCalled()
  })

  it('a server-side monthly-quota rejection opens the dialog via handleError', async () => {
    const rejection = { code: 'MN001', message: 'entitlement_limit_exceeded' }
    const recordFn = vi.fn().mockRejectedValue(rejection)
    gate.handleError.mockReturnValue(true)
    const user = userEvent.setup()
    renderModal(recordFn)
    await walkToConfirm(user)
    await user.click(screen.getByTestId('receipt-save'))

    await waitFor(() => expect(gate.handleError).toHaveBeenCalledWith(rejection))
    // The entitlement rejection must not be mistaken for a possible-duplicate warning.
    expect(screen.queryByTestId('receipt-save-anyway')).not.toBeInTheDocument()
  })

  it('an unrelated save error keeps using the existing generic error handling', async () => {
    const recordFn = vi.fn().mockRejectedValue(new Error('network down'))
    gate.handleError.mockReturnValue(false)
    const user = userEvent.setup()
    renderModal(recordFn)
    await walkToConfirm(user)
    await user.click(screen.getByTestId('receipt-save'))

    await waitFor(() => expect(gate.handleError).toHaveBeenCalled())
    expect(screen.queryByTestId('plan-limit-dialog')).not.toBeInTheDocument()
    expect(screen.getByText(i18n.t('common:saveError'))).toBeInTheDocument()
  })

  it('the possible-duplicate flow is unaffected: handleError returning false for it falls through unchanged', async () => {
    const calls: RecordReceiptInput[] = []
    const recordFn = vi.fn(async (i: RecordReceiptInput) => {
      calls.push(i)
      if (!i.possibleDuplicateConfirmed) throw new Error('possible_duplicate_requires_confirmation')
      return { receiptId: 'r1', transactionId: 't1', duplicate: 'none' as const }
    })
    gate.handleError.mockReturnValue(false)
    const user = userEvent.setup()
    renderModal(recordFn)
    await walkToConfirm(user)
    await user.click(screen.getByTestId('receipt-save'))
    await waitFor(() => expect(screen.getByTestId('receipt-save-anyway')).toBeInTheDocument())
  })
})

const dateField = () => screen.getByTestId('receipt-date')

describe('ReceiptReviewModal — Premium 1.0 Gate 1d (OCR-absent date falls back to the profile day; OCR dates are never overridden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('defaults the date to the household reporting day when OCR found no date candidate', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    renderModal(vi.fn())
    // 11:00 UTC on 2026-06-15 is already 2026-06-16 in Pacific/Kiritimati (UTC+14).
    expect(dateField()).toHaveValue('2026-06-16')
  })

  it('the fallback date remains fully editable', () => {
    renderModal(vi.fn())
    fireEvent.change(dateField(), { target: { value: '2020-03-15' } })
    expect(dateField()).toHaveValue('2020-03-15')
  })

  it('self-corrects the untouched fallback date once the profile finishes loading, without resetting the step or other fields', async () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    const d = draft()
    const { rerender } = render(
      <ToastProvider dismissLabel="close">
        <ReceiptReviewModal open onClose={vi.fn()} draft={d} imageSha256={'a'.repeat(64)} householdId="hh" accounts={[account]} categories={[category]} baseCurrency="MDL" profileCurrency="MDL" onSaved={vi.fn()} makeRequestId={() => 'req-1'} recordFn={vi.fn()} />
      </ToastProvider>,
    )
    fireEvent.change(screen.getByTestId('receipt-merchant'), { target: { value: 'Edited Merchant' } })
    expect(dateField()).toHaveValue('2026-06-15')

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(
      <ToastProvider dismissLabel="close">
        <ReceiptReviewModal open onClose={vi.fn()} draft={d} imageSha256={'a'.repeat(64)} householdId="hh" accounts={[account]} categories={[category]} baseCurrency="MDL" profileCurrency="MDL" onSaved={vi.fn()} makeRequestId={() => 'req-1'} recordFn={vi.fn()} />
      </ToastProvider>,
    )
    await waitFor(() => expect(dateField()).toHaveValue('2026-06-16'))
    expect(screen.getByTestId('receipt-merchant')).toHaveValue('Edited Merchant')
  })

  it('never overwrites the fallback date once the user has edited it, even if the profile resolves afterwards', () => {
    const d = draft()
    const { rerender } = render(
      <ToastProvider dismissLabel="close">
        <ReceiptReviewModal open onClose={vi.fn()} draft={d} imageSha256={'a'.repeat(64)} householdId="hh" accounts={[account]} categories={[category]} baseCurrency="MDL" profileCurrency="MDL" onSaved={vi.fn()} makeRequestId={() => 'req-1'} recordFn={vi.fn()} />
      </ToastProvider>,
    )
    fireEvent.change(dateField(), { target: { value: '2020-01-01' } })

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(
      <ToastProvider dismissLabel="close">
        <ReceiptReviewModal open onClose={vi.fn()} draft={d} imageSha256={'a'.repeat(64)} householdId="hh" accounts={[account]} categories={[category]} baseCurrency="MDL" profileCurrency="MDL" onSaved={vi.fn()} makeRequestId={() => 'req-1'} recordFn={vi.fn()} />
      </ToastProvider>,
    )
    expect(dateField()).toHaveValue('2020-01-01')
  })

  it('a date detected by OCR is used verbatim and is never overridden by the profile day', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    const withOcrDate: ReceiptOcrResult = { ...draft(), date: { value: { iso: '2026-07-20', ambiguous: false, rawText: '20.07.2026', confidence: 0.8, evidence: ev }, confidence: 0.8, evidence: [ev], reason: '', source: 'printed' } }
    render(
      <ToastProvider dismissLabel="close">
        <ReceiptReviewModal open onClose={vi.fn()} draft={withOcrDate} imageSha256={'a'.repeat(64)} householdId="hh" accounts={[account]} categories={[category]} baseCurrency="MDL" profileCurrency="MDL" onSaved={vi.fn()} makeRequestId={() => 'req-1'} recordFn={vi.fn()} />
      </ToastProvider>,
    )
    expect(dateField()).toHaveValue('2026-07-20')
  })

  it('the (possibly fallback-defaulted) date is what gets persisted as the transaction date', async () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    const user = userEvent.setup({ delay: null })
    const calls: RecordReceiptInput[] = []
    const recordFn = vi.fn(async (i: RecordReceiptInput) => { calls.push(i); return { receiptId: 'r1', transactionId: 't1', duplicate: 'none' as const } })
    renderModal(recordFn)
    await walkToConfirm(user)
    await user.click(screen.getByTestId('receipt-save'))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]!.receiptDate).toBe('2026-06-16')
  })
})
