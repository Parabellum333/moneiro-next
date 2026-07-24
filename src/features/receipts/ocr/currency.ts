/**
 * Currency detection. Unambiguous ISO codes and unique symbols resolve to a
 * single currency; genuinely ambiguous symbols ($, ¥, kr) yield VARIANTS plus an
 * ambiguity flag — the extractor never silently commits to one, and profile/base
 * currency stays a suggestion, never an invented fact.
 */

export interface CurrencyMatch {
  /** Candidate ISO codes (one when unambiguous, several when not). */
  candidates: string[]
  ambiguous: boolean
  raw: string
  start: number
  end: number
}

// ISO 4217 codes we recognize as printed on receipts.
const ISO_CODES = [
  'RON', 'EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'TRY',
  'ILS', 'INR', 'JPY', 'CNY', 'CAD', 'AUD', 'NZD', 'BRL', 'MXN', 'IDR', 'BGN', 'MDL',
]
const ISO_RE = new RegExp(`\\b(${ISO_CODES.join('|')})\\b`, 'g')

// Unique, unambiguous symbols/words → single currency.
const UNIQUE: { token: string; code: string }[] = [
  { token: 'R$', code: 'BRL' },
  { token: '€', code: 'EUR' },
  { token: '£', code: 'GBP' },
  { token: '₺', code: 'TRY' },
  { token: '₪', code: 'ILS' },
  { token: '₹', code: 'INR' },
  { token: 'zł', code: 'PLN' },
  { token: 'Kč', code: 'CZK' },
  { token: 'lei', code: 'RON' },
  { token: 'Rp', code: 'IDR' },
]

// Ambiguous symbols → several plausible currencies (variants).
const AMBIGUOUS: { token: string; codes: string[] }[] = [
  { token: '$', codes: ['USD', 'CAD', 'AUD', 'NZD', 'MXN'] },
  { token: '¥', codes: ['JPY', 'CNY'] },
  { token: 'kr', codes: ['SEK', 'NOK', 'DKK'] },
]

/** Finds currency indicators in a line, marking ambiguous symbols. */
export function findCurrencies(line: string): CurrencyMatch[] {
  const out: CurrencyMatch[] = []

  let m: RegExpExecArray | null
  ISO_RE.lastIndex = 0
  while ((m = ISO_RE.exec(line)) !== null) {
    out.push({ candidates: [m[1]!], ambiguous: false, raw: m[0], start: m.index, end: m.index + m[0].length })
  }

  for (const { token, code } of UNIQUE) {
    let idx = line.indexOf(token)
    while (idx !== -1) {
      out.push({ candidates: [code], ambiguous: false, raw: token, start: idx, end: idx + token.length })
      idx = line.indexOf(token, idx + token.length)
    }
  }

  for (const { token, codes } of AMBIGUOUS) {
    let idx = line.indexOf(token)
    while (idx !== -1) {
      out.push({ candidates: codes, ambiguous: true, raw: token, start: idx, end: idx + token.length })
      idx = line.indexOf(token, idx + token.length)
    }
  }

  return out.sort((a, b) => a.start - b.start)
}
