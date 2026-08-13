import { normalizeAmountInput, roundToDecimals, sumAmounts } from '@/features/finance/money'
import type { FxRateOrigin } from '@/features/fx/types'
import type { ReceiptOcrResult } from '../ocr/ocrTypes'

/**
 * Etapa 4C — the confirmed, in-memory review model that a verified receipt turns
 * into. NOTHING here is persisted until the user confirms: no photo, object URL,
 * blob, raw OCR text or evidence — only these structured, user-editable fields.
 */

export interface ReceiptItemDraft {
  description: string
  quantity: string
  unitPrice: string
  lineTotal: string
}

/** The chosen receipt→account conversion (how much left the account). */
export interface ReceiptChargeChoice {
  /** Amount charged to the account, in the account currency (decimal string). */
  chargeAmount: string
  /** receipt→account rate (decimal string). */
  rate: string
  origin: FxRateOrigin
  fxRateId?: string | null
  provider?: string
  effectiveDate?: string
}

/** The mutable review form (steps 1 + 2). */
export interface ReceiptReviewState {
  merchant: string
  description: string
  date: string
  currency: string
  total: string
  subtotal: string
  tax: string
  discount: string
  tip: string
  accountId: string
  categoryId: string
  status: 'pending' | 'cleared'
  note: string
  items: ReceiptItemDraft[]
}

/** Read-only OCR context shown alongside the form (alternatives + ambiguity). */
export interface ReceiptDraftContext {
  dateAlternatives: string[]
  currencyAlternatives: string[]
  totalAlternatives: string[]
  ambiguousDate: boolean
  ambiguousCurrency: boolean
  lowConfidence: boolean
  ocrLocale: string | null
  /** True when `state.date` came from the OCR draft itself — never true for
   *  the `today` fallback. Callers must never overwrite a real OCR date, and
   *  may only keep re-deriving the fallback (e.g. once the household
   *  timezone resolves) while this is false. */
  dateFromOcr: boolean
}

function two(n: number): string {
  return String(n).padStart(2, '0')
}

/** Today as an ISO date (injectable for tests via `today`). */
function isoToday(today?: string): string {
  if (today) return today
  const d = new Date()
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

function dateFromCandidate(iso: string | undefined, y?: number, m?: number, d?: number): string | undefined {
  if (iso) return iso
  if (y && m && d) return `${y}-${two(m)}-${two(d)}`
  return undefined
}

/**
 * Maps an OCR draft to the initial review state + context. Pure and lossless
 * for money (decimal strings only). Nothing is invented: absent fields stay
 * empty and are flagged for the user to fill in.
 */
export function toReceiptReview(
  result: ReceiptOcrResult,
  opts: { profileCurrency: string; today?: string },
): { state: ReceiptReviewState; context: ReceiptDraftContext } {
  const total = result.total?.value.amount ?? ''
  const subtotal = result.subtotal?.value.amount ?? ''
  const tax = result.taxes[0]?.value.amount ?? ''
  const currency = result.currency?.value ?? result.total?.value.currency ?? opts.profileCurrency
  const dc = result.date?.value
  const ocrDate = dateFromCandidate(dc?.iso, dc?.year, dc?.month, dc?.day)
  const date = ocrDate ?? isoToday(opts.today)

  const items: ReceiptItemDraft[] = result.items.slice(0, 200).map((it) => ({
    description: it.description.value,
    quantity: it.quantity?.value ?? '',
    unitPrice: it.unitPrice?.amount ?? '',
    lineTotal: it.total?.amount ?? '',
  }))

  const state: ReceiptReviewState = {
    merchant: result.merchant?.value ?? '',
    description: '',
    date,
    currency: currency.toUpperCase(),
    total,
    subtotal,
    tax,
    discount: '',
    tip: '',
    accountId: '',
    categoryId: '',
    status: 'cleared',
    note: '',
    items,
  }

  const context: ReceiptDraftContext = {
    dateAlternatives: [],
    currencyAlternatives: result.currency?.alternatives ?? [],
    totalAlternatives: (result.total?.alternatives ?? []).map((c) => c.amount),
    ambiguousDate: dc?.ambiguous ?? false,
    ambiguousCurrency: result.warnings.some((w) => w.code === 'ambiguous_currency'),
    lowConfidence: result.overallConfidence < 0.5,
    ocrLocale: result.selectedLanguage ?? null,
    dateFromOcr: ocrDate != null,
  }
  return { state, context }
}

/** Normalized fingerprint for possible-duplicate detection (merchant+date+ccy+total). */
export function receiptFingerprint(
  merchant: string | null,
  date: string,
  currency: string,
  total: string,
): string {
  const m =
    (merchant ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 80) || 'unknown'
  return `${m}|${date}|${currency.toUpperCase()}|${normalizeAmountInput(total)}`.slice(0, 200)
}

/**
 * Exact difference `total − Σ(line totals)` (may be non-zero: VAT, discounts,
 * tips, rounding). BigInt math only; callers just display it and confirm.
 */
export function itemsDifference(items: ReceiptItemDraft[], total: string, decimals = 2): string {
  const lines = items.map((i) => i.lineTotal).filter((v) => v && /^\d/.test(normalizeAmountInput(v)))
  const sum = lines.length ? sumAmounts(lines.map(normalizeAmountInput)) : '0'
  const raw = fromScaled(toScaled(normalizeAmountInput(total || '0')) - toScaled(sum))
  return trimZeros(roundToDecimals(raw, Math.min(4, Math.max(0, decimals))))
}

/** Trims trailing fractional zeros (and a trailing dot): '500.0000'→'500', '1.3750'→'1.375'. */
function trimZeros(v: string): string {
  return v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v
}

function toScaled(v: string): bigint {
  const negative = v.startsWith('-')
  const [i, f = ''] = v.replace('-', '').split('.')
  const frac = (f + '0000').slice(0, 4)
  const val = BigInt(i || '0') * 10000n + BigInt(frac || '0')
  return negative ? -val : val
}
function fromScaled(v: bigint): string {
  const neg = v < 0n
  const abs = neg ? -v : v
  return `${neg ? '-' : ''}${abs / 10000n}.${(abs % 10000n).toString().padStart(4, '0')}`
}
