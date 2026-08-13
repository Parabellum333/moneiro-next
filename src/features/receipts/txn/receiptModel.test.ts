import { describe, expect, it } from 'vitest'
import { itemsDifference, receiptFingerprint, toReceiptReview } from './receiptModel'
import type { ReceiptOcrResult } from '../ocr/ocrTypes'

const ev = { line: 0, lineText: 'x', rule: 'r' }
function draft(over: Partial<ReceiptOcrResult> = {}): ReceiptOcrResult {
  return {
    engine: 'tesseract-local',
    selectedLanguage: 'ro',
    effectiveLanguages: ['ron'],
    direction: 'ltr',
    merchant: { value: 'Cafe Bar', confidence: 0.7, evidence: [ev], reason: '', source: 'printed' },
    total: { value: { amount: '123.45', rawText: '123,45', currency: 'MDL', confidence: 0.9, evidence: ev }, confidence: 0.9, evidence: [ev], reason: '', source: 'printed', alternatives: [{ amount: '120.00', rawText: '120', confidence: 0.5, evidence: ev }] },
    currency: { value: 'MDL', confidence: 0.9, evidence: [ev], reason: '', source: 'printed', alternatives: ['RON'] },
    taxes: [],
    items: [{ description: { value: 'Coffee', confidence: 0.6, evidence: [ev], reason: '', source: 'printed' }, total: { amount: '60.00', rawText: '60', confidence: 0.6, evidence: ev } }],
    rawText: 'Cafe Bar\nTOTAL 123,45 MDL',
    overallConfidence: 0.8,
    warnings: [],
    ...over,
  }
}

describe('toReceiptReview', () => {
  it('maps the confirmed fields, keeps alternatives, and never invents money', () => {
    const { state, context } = toReceiptReview(draft({ date: { value: { iso: '2026-07-20', ambiguous: false, rawText: '20.07.2026', confidence: 0.8, evidence: ev }, confidence: 0.8, evidence: [ev], reason: '', source: 'printed' } }), { profileCurrency: 'MDL' })
    expect(state.merchant).toBe('Cafe Bar')
    expect(state.total).toBe('123.45')
    expect(state.currency).toBe('MDL')
    expect(state.date).toBe('2026-07-20')
    expect(state.items).toHaveLength(1)
    expect(state.items[0]!.lineTotal).toBe('60.00')
    expect(context.currencyAlternatives).toContain('RON')
    expect(context.totalAlternatives).toContain('120.00')
    expect(context.dateFromOcr).toBe(true)
  })

  it('flags ambiguity and falls back to the profile currency + today when absent', () => {
    const { state, context } = toReceiptReview(
      draft({ currency: undefined, total: undefined, date: { value: { ambiguous: true, rawText: '?', confidence: 0.2, evidence: ev }, confidence: 0.2, evidence: [ev], reason: '', source: 'derived' }, warnings: [{ code: 'ambiguous_currency', severity: 'warn' }], overallConfidence: 0.3 }),
      { profileCurrency: 'EUR', today: '2026-07-24' },
    )
    expect(state.currency).toBe('EUR')
    expect(state.total).toBe('')
    expect(state.date).toBe('2026-07-24')
    expect(context.ambiguousDate).toBe(true)
    expect(context.ambiguousCurrency).toBe(true)
    expect(context.lowConfidence).toBe(true)
    // OCR found only an ambiguous/incomplete date candidate (no iso, no
    // y/m/d) — `state.date` came from the `today` fallback, not OCR.
    expect(context.dateFromOcr).toBe(false)
  })

  it('Premium 1.0 Gate 1d: dateFromOcr is false when OCR found no date candidate at all, using the injected fallback', () => {
    const { state, context } = toReceiptReview(
      draft({ date: undefined }),
      { profileCurrency: 'MDL', today: '2026-06-16' },
    )
    expect(state.date).toBe('2026-06-16')
    expect(context.dateFromOcr).toBe(false)
  })

  it('Premium 1.0 Gate 1d: a y/m/d-only OCR date candidate (no iso) still counts as dateFromOcr — never overridden by the fallback', () => {
    const { state, context } = toReceiptReview(
      draft({ date: { value: { year: 2026, month: 3, day: 5, ambiguous: false, rawText: '05.03.2026', confidence: 0.7, evidence: ev }, confidence: 0.7, evidence: [ev], reason: '', source: 'printed' } }),
      { profileCurrency: 'MDL', today: '2026-06-16' },
    )
    expect(state.date).toBe('2026-03-05')
    expect(context.dateFromOcr).toBe(true)
  })
})

describe('receiptFingerprint', () => {
  it('is deterministic and normalizes the merchant', () => {
    expect(receiptFingerprint('Café  BAR!!', '2026-07-20', 'mdl', '123,45')).toBe('caf-bar|2026-07-20|MDL|123.45')
    expect(receiptFingerprint(null, '2026-07-20', 'MDL', '10')).toBe('unknown|2026-07-20|MDL|10')
  })
  it('always meets the 8-char minimum', () => {
    expect(receiptFingerprint('a', '2026-07-20', 'MDL', '1').length).toBeGreaterThanOrEqual(8)
  })
})

describe('itemsDifference (exact, currency-aware)', () => {
  it('reports total − Σ(line totals) at the currency precision', () => {
    // 2 decimals (default): 123.45 − (60 + 63.45) = 0
    expect(itemsDifference([{ description: 'a', quantity: '', unitPrice: '', lineTotal: '60' }, { description: 'b', quantity: '', unitPrice: '', lineTotal: '63.45' }], '123.45', 2)).toBe('0')
    // non-zero difference (VAT/tip): 100 − 90 = 10
    expect(itemsDifference([{ description: 'a', quantity: '', unitPrice: '', lineTotal: '90' }], '100', 2)).toBe('10')
  })
  it('respects 0-decimal (JPY) and 3-decimal (BHD) currencies', () => {
    expect(itemsDifference([{ description: 'a', quantity: '', unitPrice: '', lineTotal: '500' }], '1000', 0)).toBe('500')
    expect(itemsDifference([{ description: 'a', quantity: '', unitPrice: '', lineTotal: '1.125' }], '2.500', 3)).toBe('1.375')
  })
})
