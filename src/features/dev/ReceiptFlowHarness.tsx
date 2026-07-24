import { useState } from 'react'
import { ReceiptScanModal } from '@/features/receipts/ocr/components/ReceiptScanModal'
import { ReceiptReviewModal } from '@/features/receipts/txn/ReceiptReviewModal'
import type { UseReceiptOcrDeps } from '@/features/receipts/ocr/useReceiptOcr'
import type { ReceiptOcrResult } from '@/features/receipts/ocr/ocrTypes'
import type { AccountView, CategoryView } from '@/features/finance/model'
import type { FxRateProvider } from '@/features/fx/fxService'
import type { RecordReceiptInput, RecordReceiptResult } from '@/features/receipts/txn/receiptTransactionService'
import { suggestOcrLanguage } from '@/features/receipts/ocr/languages'

/**
 * DEV / e2e ONLY harness (never in production builds). It drives the FULL 4C
 * flow deterministically: capture → local OCR (fake) → review → confirm. The FX
 * provider and the save are injected so no backend/auth is needed; the spec
 * asserts the whole flow works and that nothing about the receipt (bytes, hash,
 * OCR text, base64) is ever sent.
 */

function deterministicResult(): ReceiptOcrResult {
  const ev = { line: 0, lineText: 'TOTAL 88.00 RON', rule: 'label:total' }
  return {
    engine: 'tesseract-local',
    selectedLanguage: 'ro',
    effectiveLanguages: ['ron'],
    direction: 'ltr',
    merchant: { value: 'MAGAZIN TEST', confidence: 0.7, evidence: [ev], reason: 'top line', source: 'printed' },
    total: { value: { amount: '88.00', rawText: '88.00', currency: 'RON', confidence: 0.9, evidence: ev }, confidence: 0.9, evidence: [ev], reason: 'total label', source: 'printed' },
    currency: { value: 'RON', confidence: 0.9, evidence: [ev], reason: 'printed code', source: 'printed' },
    taxes: [],
    items: [{ description: { value: 'Item A', confidence: 0.6, evidence: [ev], reason: 'line', source: 'printed' }, total: { amount: '88.00', rawText: '88.00', confidence: 0.6, evidence: ev } }],
    rawText: 'MAGAZIN TEST\nTOTAL 88.00 RON',
    overallConfidence: 0.82,
    warnings: [],
  }
}

const fakeOcr: UseReceiptOcrDeps = {
  makeProvider: () => ({
    async extract(_image, hooks) {
      hooks?.onProgress?.(0.5)
      return deterministicResult()
    },
    dispose() {},
  }),
  enhance: async (blob) => blob,
}

// A EUR receipt (for the cross-currency flow: EUR receipt → USD account → MDL base).
function eurResult(): ReceiptOcrResult {
  const r = deterministicResult()
  return { ...r, currency: { ...r.currency!, value: 'EUR' }, total: { ...r.total!, value: { ...r.total!.value, amount: '100.00', currency: 'EUR' } }, items: [] }
}

const fakeFx: FxRateProvider = {
  async lookup(input) {
    const pair = `${input.base}/${input.quote}`
    const rates: Record<string, { rate: string; id: string }> = { 'EUR/USD': { rate: '1.08', id: 'fx-eurusd' }, 'USD/MDL': { rate: '17.60', id: 'fx-usdmdl' }, 'EUR/RON': { rate: '4.97', id: 'fx-eurron' } }
    const hit = rates[pair]
    if (hit) return { status: 'ok', rate: hit.rate, base: input.base, quote: input.quote, source: 'ECB', rateKind: 'official_reference', requestedDate: input.date, effectiveDate: input.date, staleDays: 0, isReference: true, fxRateId: hit.id, provider: 'frankfurter:ECB', warnings: [] }
    return { status: 'missing_rate', base: input.base, quote: input.quote, source: 'FRANKFURTER_BLEND', requestedDate: input.date }
  },
}

const account: AccountView = {
  id: 'acc-ron', name: 'Cash', type: 'cash', currency: 'RON', initial_balance: '0', institution: null,
  include_in_net_worth: true, is_liability: false, available_for_spending: true, is_archived: false, balance: '0', overdraft_limit: null,
}
const usdAccount: AccountView = { ...account, id: 'acc-usd', name: 'USD acc', type: 'checking', currency: 'USD' }
const category: CategoryView = { id: 'cat-groceries', key: 'groceries', name: null, kind: 'expense', is_default: true, is_essential: false, is_archived: false }

export function ReceiptFlowHarness() {
  const xc = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('xc')
  const [draft, setDraft] = useState<{ result: ReceiptOcrResult; sha256: string } | null>(null)
  const [savedId, setSavedId] = useState<string | null>(null)
  const [lastCharge, setLastCharge] = useState<string>('')
  const [lastBase, setLastBase] = useState<string>('')

  const recordFn = async (input: RecordReceiptInput): Promise<RecordReceiptResult> => {
    setLastCharge(input.charge.chargeAmount)
    setLastBase(input.baseRate ?? '')
    return { receiptId: 'rcpt-1', transactionId: 'txn-1', duplicate: 'none' }
  }

  return (
    <div style={{ padding: 16, fontFamily: 'system-ui', maxWidth: '100%', overflowWrap: 'anywhere' }}>
      <h1>Receipt flow harness</h1>
      <dl style={{ marginBottom: 16, wordBreak: 'break-all' }}>
        <dt>Saved receipt id</dt>
        <dd data-testid="flow-saved">{savedId ?? ''}</dd>
        <dt>Charge amount</dt>
        <dd data-testid="flow-charge">{lastCharge}</dd>
        <dt>Base rate</dt>
        <dd data-testid="flow-base">{lastBase}</dd>
      </dl>

      {!draft && (
        <ReceiptScanModal open onClose={() => setDraft(null)} onDraft={(result, sha256) => setDraft({ result: xc ? eurResult() : result, sha256 })} defaultLanguage={suggestOcrLanguage('ro', 'ro')} profileCurrency="RON" ocrDeps={fakeOcr} />
      )}
      {draft && (
        <ReceiptReviewModal
          open
          onClose={() => setDraft(null)}
          draft={draft.result}
          imageSha256={draft.sha256}
          householdId="hh-test"
          accounts={xc ? [usdAccount] : [account]}
          categories={[category]}
          baseCurrency={xc ? 'MDL' : 'RON'}
          profileCurrency={xc ? 'EUR' : 'RON'}
          fxProvider={fakeFx}
          makeRequestId={() => 'req-test'}
          recordFn={recordFn}
          onSaved={setSavedId}
        />
      )}
    </div>
  )
}
