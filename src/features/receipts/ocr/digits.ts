/**
 * Digit normalization for OCR text. Converts Arabic-Indic, Extended Arabic-Indic
 * (Persian) and Devanagari digits to ASCII 0-9 so downstream money/date parsing
 * is script-agnostic. Pure and unit-tested.
 */

// Ranges: each maps its offset to ASCII '0'..'9'.
const DIGIT_RANGES: [number, number][] = [
  [0x0660, 0x0669], // Arabic-Indic ٠-٩
  [0x06f0, 0x06f9], // Extended Arabic-Indic (Persian/Urdu) ۰-۹
  [0x0966, 0x096f], // Devanagari ०-९ (Hindi)
]

/** Replaces non-ASCII decimal digits with ASCII 0-9; leaves everything else. */
export function normalizeDigits(input: string): string {
  let out = ''
  for (const ch of input) {
    const cp = ch.codePointAt(0)!
    let mapped = ch
    for (const [start, end] of DIGIT_RANGES) {
      if (cp >= start && cp <= end) {
        mapped = String.fromCharCode(0x30 + (cp - start))
        break
      }
    }
    out += mapped
  }
  return out
}

/** True if the character is an ASCII digit after normalization. */
export function isAsciiDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9'
}
