import { useState } from 'react'
import { ReceiptScanModal } from '@/features/receipts/ocr/components/ReceiptScanModal'
import type { UseReceiptOcrDeps } from '@/features/receipts/ocr/useReceiptOcr'
import type { ReceiptOcrResult } from '@/features/receipts/ocr/ocrTypes'
import { suggestOcrLanguage } from '@/features/receipts/ocr/languages'

/**
 * DEV / e2e ONLY harness (never in production builds). It drives the full 4B
 * flow (capture → language → OCR → draft). By default it uses the REAL
 * LocalOcrProvider (the smoke-test); with `?fake` it injects a deterministic
 * provider so responsive checks never run heavy OCR. The companion Playwright
 * spec asserts nothing about the receipt (bytes, hash, text, values) leaves the
 * browser — only Tesseract asset requests are allowed.
 */

function deterministicResult(): ReceiptOcrResult {
  const ev = { line: 0, lineText: 'TOTAL 12,50 RON', rule: 'label:total' }
  return {
    engine: 'tesseract-local',
    selectedLanguage: 'ro',
    effectiveLanguages: ['ron'],
    direction: 'ltr',
    merchant: { value: 'MAGAZIN TEST', confidence: 0.6, evidence: [ev], reason: 'top line', source: 'printed' },
    total: {
      value: { amount: '12.50', rawText: '12,50', currency: 'RON', confidence: 0.9, evidence: ev },
      confidence: 0.9,
      evidence: [ev],
      reason: 'last total label',
      source: 'printed',
    },
    currency: { value: 'RON', confidence: 0.9, evidence: [ev], reason: 'printed code', source: 'printed' },
    taxes: [],
    items: [],
    rawText: 'MAGAZIN TEST\nTOTAL 12,50 RON',
    overallConfidence: 0.82,
    warnings: [],
  }
}

const fakeDeps: UseReceiptOcrDeps = {
  makeProvider: () => ({
    async extract(_image, hooks) {
      hooks?.onProgress?.(0.5)
      return deterministicResult()
    },
    dispose() {},
  }),
  enhance: async (blob) => blob,
}

export function ReceiptScanHarness() {
  const [draft, setDraft] = useState<ReceiptOcrResult | null>(null)
  const useFake =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('fake')

  return (
    <div style={{ padding: 16, fontFamily: 'system-ui', maxWidth: '100%', overflowWrap: 'anywhere' }}>
      <h1>Receipt scan harness</h1>
      <dl style={{ marginBottom: 16, wordBreak: 'break-all' }}>
        <dt>Draft total</dt>
        <dd data-testid="draft-total">{draft?.total?.value.amount ?? ''}</dd>
        <dt>Draft currency</dt>
        <dd data-testid="draft-currency">{draft?.currency?.value ?? ''}</dd>
        <dt>Overall confidence</dt>
        <dd data-testid="draft-confidence">{draft ? String(draft.overallConfidence) : ''}</dd>
      </dl>
      <ReceiptScanModal
        open
        onClose={() => setDraft(null)}
        onDraft={setDraft}
        defaultLanguage={suggestOcrLanguage('ro', 'ro')}
        profileCurrency="RON"
        ocrDeps={useFake ? fakeDeps : undefined}
      />
    </div>
  )
}
