/**
 * Exact decimal parsing for statement amounts — NO float, NO parseFloat. Turns a
 * bank-formatted number string into a canonical signed decimal string (e.g.
 * "-1234.56"). Separators are explicit (the user picks them in the CSV wizard)
 * with a best-effort auto fallback. Negative is detected from a leading/trailing
 * minus or accounting parentheses.
 */

export type Sep = '.' | ',' | ' ' | "'" | ''

export interface DecimalOptions {
  decimalSeparator?: '.' | ','
  thousandsSeparator?: Sep
}

const DIGITS_RE = /^\d+(\.\d+)?$/

/** Canonicalizes a plain "digits[.digits]" magnitude: trims leading zeros in the
 *  integer part and trailing zeros in the fraction (so "0012.50" → "12.5"). */
function canonical(sign: string, magnitude: string): string {
  const [intPart = '0', fracRaw = ''] = magnitude.split('.')
  const intClean = intPart.replace(/^0+(?=\d)/, '') || '0'
  const frac = fracRaw.replace(/0+$/, '')
  const m = frac ? `${intClean}.${frac}` : intClean
  return m === '0' ? '0' : `${sign}${m}`
}

/** Parses a bank-formatted number to an exact signed decimal string, or null. */
export function parseSignedDecimal(raw: string, opts: DecimalOptions = {}): string | null {
  if (raw == null) return null
  let s = String(raw).trim()
  if (s === '') return null

  // Accounting negatives: (123,45) → -123,45
  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1).trim()
  }
  // Leading or trailing sign.
  if (s.startsWith('-') || s.endsWith('-')) {
    negative = true
    s = s.replace(/-/g, '').trim()
  }
  if (s.startsWith('+')) s = s.slice(1).trim()

  // Drop everything that is not a digit or a separator (currency symbols etc.).
  s = s.replace(/[^\d.,\s']/g, '')
  if (s === '') return null

  let dec = opts.decimalSeparator
  let thou = opts.thousandsSeparator
  if (!dec) {
    // Auto: the RIGHTMOST of '.'/',' that is followed by 1–2 digits at the end
    // is the decimal separator; the other becomes the thousands separator.
    const lastComma = s.lastIndexOf(',')
    const lastDot = s.lastIndexOf('.')
    if (lastComma === -1 && lastDot === -1) {
      dec = '.'
      thou = ''
    } else {
      const decIdx = Math.max(lastComma, lastDot)
      const tail = s.length - decIdx - 1
      // A single separator with exactly 3 trailing digits is treated as thousands.
      if ((lastComma === -1) !== (lastDot === -1) && tail === 3) {
        dec = decIdx === lastComma ? '.' : ',' // no decimal separator present
        thou = decIdx === lastComma ? ',' : '.'
      } else {
        dec = decIdx === lastComma ? ',' : '.'
        thou = decIdx === lastComma ? '.' : ','
      }
    }
  }

  // Remove thousands separators, normalize the decimal separator to '.'.
  if (thou) s = s.split(thou).join('')
  s = s.replace(/\s/g, '')
  if (dec === ',') s = s.replace(/\./g, '').replace(',', '.')
  else s = s.replace(/,/g, '')

  if (!DIGITS_RE.test(s)) return null
  return canonical(negative ? '-' : '', s)
}

/** Parses an unsigned magnitude (for debit/credit columns). */
export function parseMagnitude(raw: string, opts?: DecimalOptions): string | null {
  const v = parseSignedDecimal(raw, opts)
  if (v == null) return null
  return v.startsWith('-') ? v.slice(1) : v
}
