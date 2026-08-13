import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowRight, Check, Plus, Trash2 } from 'lucide-react'
import { Alert, Button, Input, Modal, Select, useToast } from '@/components/ui'
import { currencyDecimals, formatMoney, isPositiveAmount, normalizeAmountInput } from '@/features/finance/money'
import { FxRateSelector, type FxRateChoice } from '@/features/fx/components/FxRateSelector'
import type { FxRateProvider } from '@/features/fx/fxService'
import type { AccountView, CategoryView } from '@/features/finance/model'
import { categoryLabel } from '@/features/finance/model'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { tk } from '@/i18n/tk'
import type { ReceiptOcrResult } from '../ocr/ocrTypes'
import { ReceiptChargeField } from './ReceiptChargeField'
import { itemsDifference, receiptFingerprint, toReceiptReview } from './receiptModel'
import type { ReceiptChargeChoice, ReceiptItemDraft, ReceiptReviewState } from './receiptModel'
import { useRecordReceiptExpense } from './useReceiptTransactions'
import { findFingerprintDuplicates } from './receiptTransactionService'
import type { RecordReceiptInput, RecordReceiptResult } from './receiptTransactionService'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { usePlanLimitGate } from '@/features/billing/usePlanLimitGate'

/**
 * Etapa 4C — the real review + confirm flow. A verified OCR draft is reviewed
 * (fields + accounting), then EXPLICITLY confirmed to create the receipt +
 * expense atomically. NOTHING is saved until "Save expense". The photo and raw
 * OCR text are never persisted or transmitted — only the confirmed fields.
 */

type Step = 'receipt' | 'accounting' | 'confirm'

interface Props {
  open: boolean
  onClose: () => void
  draft: ReceiptOcrResult
  imageSha256: string
  householdId: string
  accounts: AccountView[]
  categories: CategoryView[]
  baseCurrency: string
  profileCurrency: string
  /** Called with the new receipt id after a successful save. */
  onSaved: (receiptId: string) => void
  /** Injectable FX provider (deterministic in tests/harness). */
  fxProvider?: FxRateProvider
  /** Injectable id generator (deterministic in tests). */
  makeRequestId?: () => string
  /** Injectable save (deterministic in tests/harness — no backend needed). */
  recordFn?: (input: RecordReceiptInput) => Promise<RecordReceiptResult>
}

const uuid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.round(Math.random() * 1e9)}`)

export function ReceiptReviewModal({ open, onClose, draft, imageSha256, householdId, accounts, categories, baseCurrency, profileCurrency, onSaved, fxProvider, makeRequestId, recordFn }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'receipts'])
  const { toast } = useToast()
  const record = useRecordReceiptExpense()
  const doRecord = recordFn ?? record.mutateAsync
  const planLimitGate = usePlanLimitGate()

  // Premium 1.0 Gate 1d — the household reporting day, used ONLY as the
  // fallback when OCR found no date (`initial.context.dateFromOcr` is
  // false). Deliberately excluded from the `initial` memo's own deps: were
  // `today` a dep, the reset-on-open effect below (which fires on ANY
  // `initial` change, even while the modal stays open) would wipe the whole
  // in-progress form — step, charge, typed fields — every time the day
  // rolls over or the profile finishes loading. Instead the effect further
  // down re-applies just `today` to `form.date`, only while the fallback is
  // still in use and the user hasn't edited the date themselves.
  const today = useProfileToday()
  const initial = useMemo(
    () => toReceiptReview(draft, { profileCurrency, today }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, profileCurrency],
  )
  const [form, setForm] = useState<ReceiptReviewState>(initial.state)
  const dateTouched = useRef(false)
  const [step, setStep] = useState<Step>('receipt')
  const [charge, setCharge] = useState<ReceiptChargeChoice | null>(null)
  const [baseChoice, setBaseChoice] = useState<FxRateChoice | null>(null)
  const [requestId, setRequestId] = useState<string>(() => (makeRequestId ?? uuid)())
  const [confirmedDup, setConfirmedDup] = useState(false)
  const [dupWarning, setDupWarning] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Reset everything when reopened with a new draft.
  useEffect(() => {
    if (open) {
      setForm(initial.state)
      setStep('receipt')
      setCharge(null)
      setBaseChoice(null)
      setRequestId((makeRequestId ?? uuid)())
      setConfirmedDup(false)
      setDupWarning(false)
      setSubmitting(false)
      setError(null)
      dateTouched.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial])

  // Premium 1.0 Gate 1d — keeps the fallback date following the household
  // day (e.g. once the profile finishes loading) while the user hasn't
  // edited it. Never runs once a real OCR date was used (`dateFromOcr`).
  useEffect(() => {
    if (initial.context.dateFromOcr) return
    if (dateTouched.current) return
    setForm((f) => (f.date === today ? f : { ...f, date: today }))
  }, [today, initial])

  const set = <K extends keyof ReceiptReviewState>(k: K, v: ReceiptReviewState[K]) => setForm((f) => ({ ...f, [k]: v }))
  const setDate = (v: string) => {
    dateTouched.current = true
    set('date', v)
  }

  const account = accounts.find((a) => a.id === form.accountId)
  const accountCurrency = account?.currency ?? ''
  const crossCurrency = !!account && form.currency !== accountCurrency
  const accountVsBase = !!account && accountCurrency !== baseCurrency
  const accountDecimals = currencyDecimals(accountCurrency || form.currency)

  const identityCharge: ReceiptChargeChoice | null =
    account && !crossCurrency && isPositiveAmount(normalizeAmountInput(form.total))
      ? { chargeAmount: normalizeAmountInput(form.total), rate: '1', origin: 'IDENTITY' }
      : null
  const effectiveCharge = crossCurrency ? charge : identityCharge

  const difference = itemsDifference(form.items, form.total, accountDecimals)
  const hasDifference = /[1-9]/.test(difference.replace('-', ''))

  const accountOptions = accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))
  const categoryOptions = [
    { value: '', label: t('money:txn.noCategory') },
    ...categories.filter((c) => c.kind === 'expense' && !c.is_archived).map((c) => ({ value: c.id, label: categoryLabel(c, (k) => tk(t, k)) })),
  ]

  const totalValid = isPositiveAmount(normalizeAmountInput(form.total))
  const canGoAccounting = totalValid && !!form.currency
  const canConfirm = canGoAccounting && !!form.accountId
  const canSave = canConfirm && !!effectiveCharge && (!accountVsBase || !!baseChoice) && !submitting

  const addItem = () => set('items', [...form.items, { description: '', quantity: '', unitPrice: '', lineTotal: '' }])
  const updateItem = (i: number, patch: Partial<ReceiptItemDraft>) => set('items', form.items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)))
  const removeItem = (i: number) => set('items', form.items.filter((_, idx) => idx !== i))

  const isProvider = (o: string) => o === 'NBM' || o === 'ECB' || o === 'FRANKFURTER_BLEND'

  async function save(forceConfirmed?: boolean) {
    if (!effectiveCharge || !account) return
    const confirmed = forceConfirmed ?? confirmedDup
    setSubmitting(true)
    setError(null)
    const fingerprint = receiptFingerprint(form.merchant || null, form.date, form.currency, form.total)
    const baseProvenance =
      accountVsBase && baseChoice
        ? {
            baseRate: baseChoice.rate,
            baseRateOrigin: baseChoice.origin,
            baseFxRateId: isProvider(baseChoice.origin) ? (baseChoice.fxRateId ?? null) : null,
            baseRateDate: (isProvider(baseChoice.origin) ? baseChoice.effectiveDate : undefined) ?? form.date,
            baseProvider: isProvider(baseChoice.origin) ? (baseChoice.provider ?? null) : null,
          }
        : {}
    try {
      const res = await doRecord({
        clientRequestId: requestId,
        accountId: form.accountId,
        categoryId: form.categoryId || null,
        status: form.status,
        note: form.note || null,
        merchant: form.merchant || null,
        description: form.description || null,
        receiptDate: form.date,
        receiptCurrency: form.currency,
        receiptTotal: normalizeAmountInput(form.total),
        subtotal: form.subtotal ? normalizeAmountInput(form.subtotal) : null,
        tax: form.tax ? normalizeAmountInput(form.tax) : null,
        discount: form.discount ? normalizeAmountInput(form.discount) : null,
        tip: form.tip ? normalizeAmountInput(form.tip) : null,
        charge: effectiveCharge,
        accountDecimals,
        ...baseProvenance,
        imageSha256,
        contentFingerprint: fingerprint,
        ocrLocale: initial.context.ocrLocale,
        possibleDuplicateConfirmed: confirmed,
        items: form.items,
      })
      toast({ message: t('receipts:review.saved'), tone: 'positive' })
      onSaved(res.receiptId)
    } catch (e) {
      // No client-side pre-check for receipt OCR (6A.3b) — the "successful
      // uses per month" quota can't be reliably counted from already-fetched
      // data, so the server's rejection is the only signal.
      if (planLimitGate.handleError(e)) {
        setSubmitting(false)
        return
      }
      const msg = e instanceof Error ? e.message : String(e)
      if (msg.includes('possible_duplicate_requires_confirmation')) {
        setDupWarning(true)
      } else {
        setError(msg)
      }
      setSubmitting(false)
    }
  }

  const back = step === 'accounting' ? () => setStep('receipt') : step === 'confirm' ? () => setStep('accounting') : undefined
  const footer = (
    <>
      {back ? (
        <Button variant="secondary" onClick={back} leadingIcon={<ArrowLeft className="h-5 w-5 rtl-flip" aria-hidden="true" />}>
          {t('common:back')}
        </Button>
      ) : (
        <Button variant="secondary" onClick={onClose}>{t('common:cancel')}</Button>
      )}
      {step === 'receipt' && (
        <Button onClick={() => setStep('accounting')} disabled={!canGoAccounting} leadingIcon={<ArrowRight className="h-5 w-5 rtl-flip" aria-hidden="true" />} data-testid="receipt-next">{t('common:next')}</Button>
      )}
      {step === 'accounting' && (
        <Button onClick={() => setStep('confirm')} disabled={!canConfirm} leadingIcon={<ArrowRight className="h-5 w-5 rtl-flip" aria-hidden="true" />} data-testid="receipt-next">{t('common:next')}</Button>
      )}
      {step === 'confirm' && (
        <Button onClick={() => save()} loading={submitting} disabled={!canSave} leadingIcon={<Check className="h-5 w-5" aria-hidden="true" />} data-testid="receipt-save">{t('receipts:review.save')}</Button>
      )}
    </>
  )

  return (
    <>
    <Modal open={open} onClose={onClose} title={t('receipts:review.title')} closeLabel={t('common:close')} footer={footer}>
      <div className="flex flex-col gap-4">
        <Alert tone="info">{t('receipts:review.privacyNote')}</Alert>

        {step === 'receipt' && (
          <div className="flex flex-col gap-3" data-testid="receipt-step-receipt">
            <Input label={t('receipts:review.merchant')} value={form.merchant} onChange={(e) => set('merchant', e.target.value)} data-testid="receipt-merchant" />
            <Input label={t('receipts:review.date')} type="date" value={form.date} onChange={(e) => setDate(e.target.value)} data-testid="receipt-date" hint={initial.context.ambiguousDate ? t('receipts:review.ambiguousDate') : undefined} />
            <Input label={t('receipts:review.currency')} value={form.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} data-testid="receipt-currency" hint={initial.context.ambiguousCurrency ? t('receipts:review.ambiguousCurrency') : undefined} />
            {initial.context.currencyAlternatives.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {initial.context.currencyAlternatives.map((alt) => (
                  <button key={alt} type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => set('currency', alt.toUpperCase())}>{alt}</button>
                ))}
              </div>
            )}
            <Input label={t('receipts:review.total')} inputMode="decimal" value={form.total} onChange={(e) => set('total', e.target.value)} data-testid="receipt-total" error={form.total && !totalValid ? tk(t, 'money:validation.amountInvalid') : undefined} />
            {initial.context.totalAlternatives.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {initial.context.totalAlternatives.map((alt) => (
                  <button key={alt} type="button" className="rounded-full border border-border px-3 py-1 text-xs tabular-nums" onClick={() => set('total', alt)}>{alt}</button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Input label={t('receipts:review.subtotal')} inputMode="decimal" value={form.subtotal} onChange={(e) => set('subtotal', e.target.value)} />
              <Input label={t('receipts:review.tax')} inputMode="decimal" value={form.tax} onChange={(e) => set('tax', e.target.value)} />
              <Input label={t('receipts:review.discount')} inputMode="decimal" value={form.discount} onChange={(e) => set('discount', e.target.value)} />
              <Input label={t('receipts:review.tip')} inputMode="decimal" value={form.tip} onChange={(e) => set('tip', e.target.value)} />
            </div>
            {initial.context.lowConfidence && <Alert tone="warning">{t('receipts:review.lowConfidence')}</Alert>}
          </div>
        )}

        {step === 'accounting' && (
          <div className="flex flex-col gap-3" data-testid="receipt-step-accounting">
            <Select label={t('receipts:review.account')} options={accountOptions} value={form.accountId} onChange={(e) => set('accountId', e.target.value)} data-testid="receipt-account" hint={accounts.length === 0 ? t('money:txn.needAccount') : undefined} />
            <Select label={t('receipts:review.category')} options={categoryOptions} value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)} data-testid="receipt-category" />
            <Select label={t('money:txn.status')} value={form.status} onChange={(e) => set('status', e.target.value as 'pending' | 'cleared')} options={[{ value: 'cleared', label: t('money:txn.cleared') }, { value: 'pending', label: t('money:txn.pending') }]} />
            <Input label={t('receipts:review.note')} value={form.note} onChange={(e) => set('note', e.target.value)} />

            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-ink">{t('receipts:review.items')}</span>
              <Button variant="secondary" onClick={addItem} leadingIcon={<Plus className="h-4 w-4" aria-hidden="true" />}>{t('receipts:review.addItem')}</Button>
            </div>
            <div className="flex flex-col gap-2" data-testid="receipt-items">
              {form.items.map((it, i) => (
                <div key={i} className="flex flex-col gap-2 rounded-md border border-border p-2">
                  <div className="flex items-end gap-2">
                    <div className="min-w-0 flex-1">
                      <Input label={t('receipts:review.itemDescription')} value={it.description} onChange={(e) => updateItem(i, { description: e.target.value })} />
                    </div>
                    <Button variant="ghost" onClick={() => removeItem(i)} aria-label={t('common:remove')} leadingIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />} />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <Input label={t('receipts:review.itemQty')} inputMode="decimal" value={it.quantity} onChange={(e) => updateItem(i, { quantity: e.target.value })} />
                    <Input label={t('receipts:review.itemUnit')} inputMode="decimal" value={it.unitPrice} onChange={(e) => updateItem(i, { unitPrice: e.target.value })} />
                    <Input label={t('receipts:review.itemTotal')} inputMode="decimal" value={it.lineTotal} onChange={(e) => updateItem(i, { lineTotal: e.target.value })} />
                  </div>
                </div>
              ))}
            </div>
            {hasDifference && (
              <div data-testid="receipt-difference">
                <Alert tone="info">{t('receipts:review.difference', { amount: formatMoney(difference, form.currency, i18n.language) })}</Alert>
              </div>
            )}
          </div>
        )}

        {step === 'confirm' && (
          <div className="flex flex-col gap-3" data-testid="receipt-step-confirm">
            {crossCurrency && account && (
              <ReceiptChargeField
                receiptCurrency={form.currency}
                accountCurrency={accountCurrency}
                date={form.date}
                receiptTotal={normalizeAmountInput(form.total)}
                accountDecimals={accountDecimals}
                provider={fxProvider}
                language={i18n.language}
                onChange={setCharge}
              />
            )}
            {accountVsBase && account && (
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium text-ink">{t('receipts:review.baseConversion', { from: accountCurrency, to: baseCurrency })}</span>
                <FxRateSelector base={accountCurrency} quote={baseCurrency} date={form.date} provider={fxProvider} onChange={setBaseChoice} />
              </div>
            )}

            <dl className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3 text-sm">
              <dt className="text-ink-muted">{t('receipts:review.merchant')}</dt>
              <dd className="text-end text-ink">{form.merchant || '—'}</dd>
              <dt className="text-ink-muted">{t('receipts:review.receiptTotal')}</dt>
              <dd className="text-end tabular-nums text-ink" data-testid="confirm-receipt-total">{formatMoney(normalizeAmountInput(form.total), form.currency, i18n.language)}</dd>
              <dt className="text-ink-muted">{t('receipts:review.charged')}</dt>
              <dd className="text-end tabular-nums text-ink" data-testid="confirm-charge">{effectiveCharge ? formatMoney(effectiveCharge.chargeAmount, accountCurrency || form.currency, i18n.language) : '—'}</dd>
              {effectiveCharge && effectiveCharge.origin !== 'IDENTITY' && (
                <>
                  <dt className="text-ink-muted">{t('receipts:review.rate')}</dt>
                  <dd className="text-end tabular-nums text-ink">1 {form.currency} = {effectiveCharge.rate} {accountCurrency} · {t(`money:fx.sources.${effectiveCharge.origin}` as 'money:fx.sources.ECB')}</dd>
                </>
              )}
              <dt className="text-ink-muted">{t('receipts:review.account')}</dt>
              <dd className="text-end text-ink">{account?.name ?? '—'}</dd>
              <dt className="text-ink-muted">{t('receipts:review.category')}</dt>
              <dd className="text-end text-ink">{categoryOptions.find((o) => o.value === form.categoryId)?.label ?? '—'}</dd>
            </dl>

            {dupWarning && <PossibleDuplicateWarning householdId={householdId} fingerprint={receiptFingerprint(form.merchant || null, form.date, form.currency, form.total)} onConfirm={() => { setConfirmedDup(true); setDupWarning(false); void save(true) }} />}
            {error && <Alert tone="danger">{t('common:saveError')}</Alert>}
          </div>
        )}
      </div>
    </Modal>
    {planLimitGate.dialogProps && <PlanLimitDialog {...planLimitGate.dialogProps} />}
    </>
  )
}

function PossibleDuplicateWarning({ householdId, fingerprint, onConfirm }: { householdId?: string; fingerprint: string; onConfirm: () => void }) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money', 'receipts'])
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    if (householdId) void findFingerprintDuplicates(householdId, fingerprint).then((d) => alive && setCount(d.length)).catch(() => alive && setCount(null))
    return () => { alive = false }
  }, [householdId, fingerprint])
  return (
    <Alert tone="warning">
      <div className="flex flex-col gap-2">
        <span>{t('receipts:review.possibleDuplicate', { count: count ?? 1 })}</span>
        <Button variant="secondary" onClick={onConfirm} data-testid="receipt-save-anyway">{t('receipts:review.saveAnyway')}</Button>
      </div>
    </Alert>
  )
}
