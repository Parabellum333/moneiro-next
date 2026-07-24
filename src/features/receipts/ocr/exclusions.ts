import { normalizeDigits } from './digits'
import { foldLabel } from './labels'

/**
 * Guards so identifiers are never mistaken for money: phone numbers, card
 * numbers, VAT/fiscal/registration ids and address lines are excluded from
 * amount extraction.
 */

const PHONE_WORD = /\b(tel|telefon|phone|fax|mob|mobil|gsm)\b/
const ID_WORD = /\b(cui|cif|c\.?i\.?f|vat\s*(no|nr|number)?|tax\s*id|reg\.?\s*com|nr\.?\s*reg|fiscal|iban|ordine)\b|j\d{1,2}\//
const ADDRESS_WORD = /\b(str|strada|street|bd|blvd|bulevard|ave|avenue|road|\brd\b|piata|sector)\b/
const MASKED_CARD = /\*{2,}\s*\d/ // a masked card number (**** 1234)
const LONG_DIGIT_RUN = /\d{7,}/ // phone/card/id-like unbroken run

/** True when a token is a masked or full card number. */
export function looksLikeCard(token: string): boolean {
  const t = normalizeDigits(token)
  if (/\*{2,}\s*\d{2,4}/.test(t)) return true
  const digits = t.replace(/\D/g, '')
  return digits.length >= 13 && digits.length <= 19 && !/[.,]\d{1,2}$/.test(t)
}

/** True when a whole LINE is an identifier/phone/address context (no money). */
export function isExclusionLine(line: string): boolean {
  const folded = foldLabel(line)
  if (PHONE_WORD.test(folded) || ID_WORD.test(folded) || ADDRESS_WORD.test(folded)) return true
  if (MASKED_CARD.test(line)) return true
  return false
}

/**
 * True when a specific numeric token on a line should NOT be read as money:
 * long unbroken digit runs (phones/cards/ids) or card-shaped tokens.
 */
export function isExcludedNumber(token: string): boolean {
  const t = normalizeDigits(token)
  if (looksLikeCard(t)) return true
  // A run of 7+ digits with no decimal part is an id/phone, not a price.
  const decimalTail = /[.,]\d{1,4}$/.test(t)
  if (!decimalTail && LONG_DIGIT_RUN.test(t.replace(/[.,\s]/g, ''))) return true
  return false
}
