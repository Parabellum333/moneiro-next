import type {
  ReceiptDateCandidate,
  ReceiptLineItemCandidate,
  ReceiptMoneyCandidate,
  ReceiptOcrEvidence,
  ReceiptOcrField,
  ReceiptOcrResult,
  ReceiptOcrWarning,
} from './ocrTypes'
import { normalizeDigits } from './digits'
import { findMoneyMatches, parseMoneyToken } from './money'
import type { DecimalHint } from './money'
import { findDates } from './dates'
import { findCurrencies } from './currency'
import { matchLabel } from './labels'
import { isExcludedNumber, isExclusionLine } from './exclusions'

/**
 * Deterministic, explainable extraction — no AI. Uses the centralized label
 * dictionary and per-locale number parsing to pick candidates from OCR lines,
 * always recording evidence and a reason, keeping alternatives when unsure, and
 * NEVER inventing a missing field. Money stays a decimal string throughout.
 */

export interface OcrLine {
  text: string
  /** 0..1 line confidence from the engine. */
  confidence: number
}

export interface ExtractContext {
  selectedLanguage: string
  effectiveLanguages: string[]
  direction: 'ltr' | 'rtl'
  /** Locale decimal separator hint ('.' or ','). */
  decimalHint: DecimalHint
  /** Base/profile currency — a suggestion only, never invented as fact. */
  profileCurrency?: string
}

type ConceptOf = 'subtotal' | 'tax' | 'total' | null

function lineConcept(text: string): ConceptOf {
  if (matchLabel(text, 'subtotal')) return 'subtotal'
  if (matchLabel(text, 'tax')) return 'tax'
  if (matchLabel(text, 'total')) return 'total'
  return null
}

function evidence(line: number, lineText: string, rule: string, start?: number, end?: number): ReceiptOcrEvidence {
  return { line, lineText, rule, matchStart: start, matchEnd: end }
}

/** Parses money tokens on a line, skipping identifier/phone/card numbers. */
function moneyOnLine(text: string, hint: DecimalHint): { amount: string; raw: string; start: number; end: number }[] {
  const out: { amount: string; raw: string; start: number; end: number }[] = []
  for (const match of findMoneyMatches(text)) {
    if (isExcludedNumber(match.raw)) continue
    const amount = parseMoneyToken(match.raw, hint)
    if (amount == null) continue
    out.push({ amount, raw: match.raw, start: match.start, end: match.end })
  }
  return out
}

function labelledMoney(
  lines: OcrLine[],
  index: number,
  hint: DecimalHint,
  rule: string,
): ReceiptMoneyCandidate | null {
  const line = lines[index]!
  // Prefer a money token on the same line (after the label); else the next line.
  const here = moneyOnLine(line.text, hint)
  if (here.length > 0) {
    const chosen = here[here.length - 1]!
    return { amount: chosen.amount, rawText: chosen.raw, confidence: line.confidence, evidence: evidence(index, line.text, rule, chosen.start, chosen.end) }
  }
  const next = lines[index + 1]
  if (next) {
    const there = moneyOnLine(next.text, hint)
    if (there.length > 0) {
      const chosen = there[0]!
      return { amount: chosen.amount, rawText: chosen.raw, confidence: next.confidence, evidence: evidence(index + 1, next.text, `${rule}:next`, chosen.start, chosen.end) }
    }
  }
  return null
}

const GRAND = /(grand|de plata|de plată|ttc|due|zahlen|payer)/i

function extractTotals(
  lines: OcrLine[],
  hint: DecimalHint,
  warnings: ReceiptOcrWarning[],
): { total?: ReceiptOcrField<ReceiptMoneyCandidate>; subtotal?: ReceiptOcrField<ReceiptMoneyCandidate>; taxes: ReceiptOcrField<ReceiptMoneyCandidate>[] } {
  const totals: { cand: ReceiptMoneyCandidate; grand: boolean }[] = []
  let subtotal: ReceiptOcrField<ReceiptMoneyCandidate> | undefined
  const taxes: ReceiptOcrField<ReceiptMoneyCandidate>[] = []

  lines.forEach((line, i) => {
    const concept = lineConcept(line.text)
    if (!concept) return
    const money = labelledMoney(lines, i, hint, `label:${concept}`)
    if (!money) return
    if (concept === 'total') totals.push({ cand: money, grand: GRAND.test(normalizeDigits(line.text)) })
    else if (concept === 'subtotal' && !subtotal) {
      subtotal = { value: money, confidence: money.confidence, evidence: [money.evidence], reason: 'subtotal label', source: 'printed' }
    } else if (concept === 'tax') {
      taxes.push({ value: money, confidence: money.confidence, evidence: [money.evidence], reason: 'tax/VAT label', source: 'printed' })
    }
  })

  let total: ReceiptOcrField<ReceiptMoneyCandidate> | undefined
  if (totals.length > 0) {
    // Prefer a "grand/total to pay" label, else the LAST total label (never the
    // largest number). Keep the rest as alternatives.
    const grandIdx = totals.map((t, i) => (t.grand ? i : -1)).filter((i) => i >= 0).pop()
    const chosenIdx = grandIdx ?? totals.length - 1
    const chosen = totals[chosenIdx]!
    const alternatives = totals.filter((_, i) => i !== chosenIdx).map((t) => t.cand)
    total = {
      value: chosen.cand,
      confidence: chosen.cand.confidence,
      evidence: [chosen.cand.evidence],
      reason: chosen.grand ? 'explicit grand-total label' : 'last total label',
      source: 'printed',
      warning: alternatives.length > 0 ? 'multiple_total_labels' : undefined,
      alternatives: alternatives.length > 0 ? alternatives : undefined,
    }
    if (alternatives.length > 0) warnings.push({ code: 'multiple_totals', field: 'total', severity: 'info' })
  } else {
    warnings.push({ code: 'total_not_found', field: 'total', severity: 'warn' })
  }
  return { total, subtotal, taxes }
}

function extractDate(lines: OcrLine[], warnings: ReceiptOcrWarning[]): ReceiptOcrField<ReceiptDateCandidate> | undefined {
  let firstAmbiguous: { cand: ReceiptDateCandidate; line: number; text: string } | null = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    for (const d of findDates(line.text)) {
      const cand: ReceiptDateCandidate = {
        iso: d.iso,
        year: d.year,
        month: d.month,
        day: d.day,
        time: d.time,
        ambiguous: d.ambiguous,
        rawText: d.raw,
        confidence: line.confidence,
        evidence: evidence(i, line.text, 'date', d.start, d.end),
      }
      if (!d.ambiguous) {
        return { value: cand, confidence: line.confidence, evidence: [cand.evidence], reason: 'unambiguous date', source: 'printed' }
      }
      if (!firstAmbiguous) firstAmbiguous = { cand, line: i, text: line.text }
    }
  }
  if (firstAmbiguous) {
    warnings.push({ code: 'ambiguous_date', field: 'date', severity: 'warn' })
    return {
      value: firstAmbiguous.cand,
      confidence: firstAmbiguous.cand.confidence,
      evidence: [firstAmbiguous.cand.evidence],
      reason: 'day/month order is ambiguous',
      source: 'printed',
      warning: 'ambiguous_date',
    }
  }
  return undefined
}

function extractCurrency(
  lines: OcrLine[],
  profileCurrency: string | undefined,
  warnings: ReceiptOcrWarning[],
): ReceiptOcrField<string> | undefined {
  const unambiguous = new Map<string, { count: number; line: number; text: string; start: number; end: number }>()
  let ambiguous: { codes: string[]; line: number; text: string; start: number; end: number } | null = null

  lines.forEach((line, i) => {
    for (const c of findCurrencies(line.text)) {
      if (!c.ambiguous) {
        const code = c.candidates[0]!
        const prev = unambiguous.get(code)
        if (prev) prev.count += 1
        else unambiguous.set(code, { count: 1, line: i, text: line.text, start: c.start, end: c.end })
      } else if (!ambiguous) {
        ambiguous = { codes: c.candidates, line: i, text: line.text, start: c.start, end: c.end }
      }
    }
  })

  if (unambiguous.size > 0) {
    const [code, info] = [...unambiguous.entries()].sort((a, b) => b[1].count - a[1].count)[0]!
    return {
      value: code,
      confidence: 0.9,
      evidence: [evidence(info.line, info.text, 'currency:iso-or-symbol', info.start, info.end)],
      reason: 'printed currency code/symbol',
      source: 'printed',
    }
  }
  if (ambiguous) {
    const amb = ambiguous as { codes: string[]; line: number; text: string; start: number; end: number }
    warnings.push({ code: 'ambiguous_currency', field: 'currency', severity: 'warn' })
    const preferred = profileCurrency && amb.codes.includes(profileCurrency) ? profileCurrency : amb.codes[0]!
    return {
      value: preferred,
      confidence: 0.4,
      evidence: [evidence(amb.line, amb.text, 'currency:ambiguous-symbol', amb.start, amb.end)],
      reason: 'ambiguous currency symbol — needs confirmation',
      source: 'printed',
      warning: 'ambiguous_currency',
      alternatives: amb.codes.filter((c) => c !== preferred),
    }
  }
  if (profileCurrency) {
    return {
      value: profileCurrency,
      confidence: 0.2,
      evidence: [],
      reason: 'suggested from your profile (not printed on the receipt)',
      source: 'profile_suggestion',
    }
  }
  return undefined
}

function extractMerchant(lines: OcrLine[]): ReceiptOcrField<string> | undefined {
  for (let i = 0; i < Math.min(lines.length, 5); i++) {
    const line = lines[i]!
    const text = line.text.trim()
    if (text.length < 2) continue
    if (isExclusionLine(text)) continue
    if (findDates(text).some((d) => d.iso || d.ambiguous)) continue
    if (lineConcept(text)) continue
    if (!/[a-zA-ZÀ-￿]/.test(text)) continue // needs letters, not a bare number
    return {
      value: text,
      confidence: Math.min(0.6, line.confidence),
      evidence: [evidence(i, line.text, 'merchant:top-line')],
      reason: 'top-of-receipt line',
      source: 'printed',
    }
  }
  return undefined
}

const PAYMENT_RE = /\b(cash|card|visa|mastercard|maestro|amex|numerar|contactless|debit|credit|efectivo|tarjeta|karte|carte)\b/i

function extractPayment(lines: OcrLine[]): ReceiptOcrField<string> | undefined {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const m = normalizeDigits(line.text).match(PAYMENT_RE)
    if (m) {
      return {
        value: m[1]!.toUpperCase(),
        confidence: Math.min(0.7, line.confidence),
        evidence: [evidence(i, line.text, 'payment:label', m.index, (m.index ?? 0) + m[1]!.length)],
        reason: 'printed payment method',
        source: 'printed',
      }
    }
  }
  return undefined
}

const QTY_RE = /^\s*(\d{1,3})\s*[x×]\s*/i

function extractItems(lines: OcrLine[], hint: DecimalHint): ReceiptLineItemCandidate[] {
  const items: ReceiptLineItemCandidate[] = []
  lines.forEach((line, i) => {
    const text = line.text.trim()
    if (text.length < 3) return
    if (lineConcept(text)) return
    if (isExclusionLine(text)) return
    // A leading quantity ("2 x ") is parsed first so its digit is not read as money.
    const qtyMatch = text.match(QTY_RE)
    let quantity: ReceiptOcrField<string> | undefined
    const scanStart = qtyMatch ? qtyMatch[0].length : 0
    if (qtyMatch) {
      quantity = {
        value: qtyMatch[1]!,
        confidence: line.confidence,
        evidence: [evidence(i, line.text, 'item:qty')],
        reason: 'leading quantity',
        source: 'printed',
      }
    }
    const money = moneyOnLine(text, hint).filter((m) => m.start >= scanStart)
    if (money.length === 0) return
    const lineTotal = money[money.length - 1]!
    const desc = text.slice(scanStart, money[0]!.start).trim()
    if (!/[a-zA-ZÀ-￿]/.test(desc)) return // needs a real description
    const unitPrice = money.length >= 2
      ? { amount: money[money.length - 2]!.amount, rawText: money[money.length - 2]!.raw, confidence: line.confidence, evidence: evidence(i, line.text, 'item:unit', money[money.length - 2]!.start, money[money.length - 2]!.end) }
      : undefined
    items.push({
      description: { value: desc, confidence: line.confidence, evidence: [evidence(i, line.text, 'item:desc')], reason: 'text before price', source: 'printed' },
      quantity,
      unitPrice,
      total: { amount: lineTotal.amount, rawText: lineTotal.raw, confidence: line.confidence, evidence: evidence(i, line.text, 'item:total', lineTotal.start, lineTotal.end) },
    })
  })
  return items
}

/** Runs the full deterministic extraction on OCR lines. */
export function extractReceipt(rawText: string, lines: OcrLine[], ctx: ExtractContext): ReceiptOcrResult {
  const warnings: ReceiptOcrWarning[] = []
  const merchant = extractMerchant(lines)
  const date = extractDate(lines, warnings)
  const { total, subtotal, taxes } = extractTotals(lines, ctx.decimalHint, warnings)
  const currency = extractCurrency(lines, ctx.profileCurrency, warnings)
  const paymentMethod = extractPayment(lines)
  const items = extractItems(lines, ctx.decimalHint)

  const engineConfidence = lines.length > 0 ? lines.reduce((a, l) => a + l.confidence, 0) / lines.length : 0
  const found = [merchant, date, total, currency].filter(Boolean).length
  const overallConfidence = Math.round(Math.min(1, engineConfidence * 0.6 + (found / 4) * 0.4) * 100) / 100
  if (overallConfidence < 0.45) warnings.push({ code: 'low_confidence', severity: 'info' })

  return {
    engine: 'tesseract-local',
    selectedLanguage: ctx.selectedLanguage,
    effectiveLanguages: ctx.effectiveLanguages,
    direction: ctx.direction,
    merchant,
    date,
    total,
    subtotal,
    taxes,
    currency,
    paymentMethod,
    items,
    rawText,
    overallConfidence,
    warnings,
  }
}

/** Splits raw text into lines with a uniform confidence (fallback path). */
export function linesFromText(rawText: string, confidence = 0.6): OcrLine[] {
  return rawText
    .split(/\r?\n/)
    .map((t) => ({ text: t, confidence }))
    .filter((l) => l.text.trim().length > 0)
}
