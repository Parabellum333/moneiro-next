import { z } from 'zod'
import { isolateValue } from '@/i18n/bidi'
import { intlLocaleFor } from '@/i18n/localeRegistry'

/**
 * Money is handled as decimal strings, never floats. All arithmetic happens in
 * PostgreSQL (numeric). These helpers only validate, normalize and format —
 * they never sum or multiply monetary values in JavaScript.
 */

// Up to 15 integer digits and up to 4 decimals (matches numeric(20,4)).
const AMOUNT_RE = /^\d{1,15}(\.\d{1,4})?$/

/** True for a non-negative decimal string that is strictly greater than zero. */
export function isPositiveAmount(value: string): boolean {
  const v = value.trim()
  if (!AMOUNT_RE.test(v)) return false
  return /[1-9]/.test(v)
}

/** Normalizes user input (comma decimal, spaces) to a canonical decimal string. */
export function normalizeAmountInput(value: string): string {
  return value.trim().replace(/\s/g, '').replace(',', '.')
}

/** Zod schema for a required positive money amount (as a string). */
export const positiveAmountSchema = z
  .string()
  .transform(normalizeAmountInput)
  .refine(isPositiveAmount, 'money:validation.amountInvalid')

// Same shape as AMOUNT_RE, with an optional leading sign.
const SIGNED_AMOUNT_RE = /^-?\d{1,15}(\.\d{1,4})?$/

/** True for a signed decimal string that is not zero (an adjustment corrects
 *  a balance up or down; a zero correction is not a correction). */
export function isNonZeroAmount(value: string): boolean {
  const v = value.trim()
  if (!SIGNED_AMOUNT_RE.test(v)) return false
  return /[1-9]/.test(v)
}

/** Zod schema for a required, signed, nonzero money amount — an adjustment's
 *  amount may be negative, unlike every other transaction type. */
export const signedNonZeroAmountSchema = z
  .string()
  .transform(normalizeAmountInput)
  .refine(isNonZeroAmount, 'money:validation.amountInvalid')

const SCALE = 4n
const SCALE_FACTOR = 10n ** SCALE

/** Parses a decimal string to a BigInt scaled to 4 decimals (exact). */
function toScaled(value: string): bigint {
  const neg = value.trim().startsWith('-')
  const [intPart, fracPartRaw = ''] = value.trim().replace('-', '').split('.')
  const frac = (fracPartRaw + '0000').slice(0, 4)
  const scaled = BigInt(intPart || '0') * SCALE_FACTOR + BigInt(frac || '0')
  return neg ? -scaled : scaled
}

/** Parses a decimal money string to integer minor units (scale 4), exactly. */
export function toMinorUnits(value: string): bigint {
  return toScaled(value)
}

/** Formats integer minor units (scale 4) back to a decimal money string. */
export function fromMinorUnits(minor: bigint): string {
  const neg = minor < 0n
  const abs = neg ? -minor : minor
  const intPart = abs / SCALE_FACTOR
  const frac = (abs % SCALE_FACTOR).toString().padStart(4, '0')
  return `${neg ? '-' : ''}${intPart.toString()}.${frac}`
}

/** Exact sum of decimal money strings (BigInt-based; never uses floats). */
export function sumAmounts(values: string[]): string {
  const total = values.reduce((acc, v) => acc + toScaled(v), 0n)
  return fromMinorUnits(total)
}

export { SCALE_FACTOR as MONEY_SCALE_FACTOR }

/**
 * Fraction digits a currency is settled in (JPY→0, USD→2, BHD→3), via Intl.
 * Internal math always keeps the full scale-4 precision; this only governs how
 * results are rounded for display/payment amounts. Defaults to 2 on failure.
 */
export function currencyDecimals(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    )
  } catch {
    return 2
  }
}

/**
 * Rounds a decimal money string to a currency's fraction digits (0–4), half up,
 * exactly (BigInt). Returns a canonical scale-4 decimal string.
 */
export function roundToDecimals(value: string, decimals: number): string {
  const d = Math.min(4, Math.max(0, Math.trunc(decimals)))
  const minor = toScaled(value)
  const factor = 10n ** BigInt(4 - d)
  if (factor === 1n) return fromMinorUnits(minor)
  const neg = minor < 0n
  const abs = neg ? -minor : minor
  const rounded = ((abs + factor / 2n) / factor) * factor
  return fromMinorUnits(neg ? -rounded : rounded)
}

/**
 * Formats an exact decimal string (NOT money) for display — a ratio, a count
 * of months, any quantity that is carried as an exact decimal string.
 *
 * Premium 1.0 Gate 9b-e-d-b.1 — "Luni acoperite 2.1429" was two defects at
 * once: four decimals nobody reads, and a `.` decimal separator in a Romanian
 * UI. Both are presentation, so both are fixed in presentation.
 *
 * The rounding is EXACT: `roundToDecimals` is BigInt half-up, and the digits
 * are then assembled as text. `Number()` and `toFixed()` never touch the
 * value, so a quantity larger than 2^53 formats digit-for-digit correctly
 * where a float would already have lost the low-order digits. Only the
 * separators come from `Intl`.
 *
 * Trailing zeros are dropped, so a whole number reads as a whole number: `3`,
 * not `3,00`.
 */
export function formatDecimalString(
  value: string | null | undefined,
  language: string,
  maxFractionDigits = 2,
): string {
  if (value == null || value === '') return ''
  const digits = Math.min(4, Math.max(0, Math.trunc(maxFractionDigits)))
  const locale = language === 'ro' ? 'ro-RO' : language === 'en' ? 'en-US' : intlLocaleFor(language)

  let rounded: string
  try {
    rounded = roundToDecimals(value, digits)
  } catch {
    return isolateValue(value, language)
  }

  const negative = rounded.startsWith('-')
  const absolute = negative ? rounded.slice(1) : rounded
  const [integerPart = '0', scale4 = ''] = absolute.split('.')
  // `roundToDecimals` always returns scale 4, so the digits beyond `digits`
  // are already zero — slicing them off cannot lose information.
  const fraction = scale4.slice(0, digits).replace(/0+$/, '')

  try {
    const format = new Intl.NumberFormat(locale)
    const grouped = format.format(BigInt(integerPart))
    const decimalSeparator =
      format.formatToParts(1.1).find((part) => part.type === 'decimal')?.value ?? '.'
    const minusSign =
      format.formatToParts(-1).find((part) => part.type === 'minusSign')?.value ?? '-'
    // A value that rounds to exactly zero is zero, never "-0".
    const isZero = integerPart === '0' && fraction === ''
    const sign = negative && !isZero ? minusSign : ''
    const body = fraction === '' ? grouped : `${grouped}${decimalSeparator}${fraction}`
    return isolateValue(`${sign}${body}`, language)
  } catch {
    return isolateValue(rounded, language)
  }
}

/**
 * Formats a decimal money string for display in the given currency/locale.
 * Parsing to a number here is display-only; it never feeds back into storage
 * or calculations.
 *
 * Etapa 5A.2: in a right-to-left UI the result is wrapped in a bidi isolate so
 * the minus sign, currency symbol and separators keep their left-to-right
 * order. In an LTR language the string is unchanged.
 */
export function formatMoney(
  value: string | null | undefined,
  currency: string,
  language: string,
): string {
  const num = value == null || value === '' ? 0 : Number(value)
  const locale = language === 'ro' ? 'ro-RO' : language === 'en' ? 'en-US' : intlLocaleFor(language)
  try {
    return isolateValue(
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
      }).format(num),
      language,
    )
  } catch {
    return isolateValue(`${value ?? '0'} ${currency}`, language)
  }
}
