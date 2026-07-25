import { directionFor } from './config'

/**
 * Etapa 5A.2 — bidirectional isolation for formatted values.
 *
 * A formatted amount ("-1.234,56 RON"), a rate, a percentage, an IBAN or a date
 * is a left-to-right run. Dropped raw into an RTL paragraph, the Unicode bidi
 * algorithm can reorder its neutral characters — the minus sign, the currency
 * symbol or the separators drift to the wrong end and the number reads wrong.
 *
 * U+2068 FIRST STRONG ISOLATE … U+2069 POP DIRECTIONAL ISOLATE fixes exactly
 * that: the run is resolved on its own (first-strong → LTR for a number) and
 * cannot reorder the text around it. This is presentation only — the value, its
 * precision and its arithmetic are untouched, and in an LTR language the string
 * is returned byte-for-byte unchanged.
 */
const FSI = '⁨'
const PDI = '⁩'

/** Wraps a formatted value in a bidi isolate, but only when the UI language is
 *  right-to-left. LTR output is returned exactly as it was. */
export function isolateValue(formatted: string, language: string): string {
  if (!formatted || directionFor(language) !== 'rtl') return formatted
  return `${FSI}${formatted}${PDI}`
}

/** Strips isolate marks — for tests and for anything that compares raw text. */
export function stripIsolates(value: string): string {
  return value.replace(/[⁦-⁩]/g, '')
}
