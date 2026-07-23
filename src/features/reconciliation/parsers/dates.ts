/**
 * Format-driven date parsing → YYYY-MM-DD (no timezone dependence). Ambiguous
 * dates (01/02/2026) require an explicit format; nothing is guessed. Supported
 * tokens: YYYY, YY, MM, M, DD, D and any literal separators.
 */

export const COMMON_DATE_FORMATS = [
  'YYYY-MM-DD',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'DD.MM.YYYY',
  'DD-MM-YYYY',
  'YYYY/MM/DD',
  'YYYYMMDD',
] as const

function escapeLiteral(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const daysInMonth = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return d <= daysInMonth[m - 1]!
}

/** Parses `raw` per `format`, returning YYYY-MM-DD or null. A trailing time
 *  (e.g. OFX YYYYMMDDHHMMSS) is ignored. */
export function parseDate(raw: string, format: string): string | null {
  const trimmed = String(raw ?? '').trim()
  if (trimmed === '') return null

  let re = '^'
  const order: ('Y' | 'y' | 'M' | 'D')[] = []
  let i = 0
  while (i < format.length) {
    if (format.startsWith('YYYY', i)) { re += '(\\d{4})'; order.push('Y'); i += 4 }
    else if (format.startsWith('YY', i)) { re += '(\\d{2})'; order.push('y'); i += 2 }
    else if (format.startsWith('MM', i) || format.startsWith('M', i)) {
      re += '(\\d{1,2})'; order.push('M'); i += format.startsWith('MM', i) ? 2 : 1
    } else if (format.startsWith('DD', i) || format.startsWith('D', i)) {
      re += '(\\d{1,2})'; order.push('D'); i += format.startsWith('DD', i) ? 2 : 1
    } else { re += escapeLiteral(format[i]!); i += 1 }
  }
  // Allow a trailing time / extra chars (OFX packs a timestamp after the date).
  const match = new RegExp(re).exec(trimmed)
  if (!match) return null

  let y = 0, m = 0, d = 0
  order.forEach((tok, idx) => {
    const v = Number(match[idx + 1])
    if (tok === 'Y') y = v
    else if (tok === 'y') y = v < 70 ? 2000 + v : 1900 + v
    else if (tok === 'M') m = v
    else if (tok === 'D') d = v
  })
  if (!isValidYmd(y, m, d)) return null
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** OFX/CAMT dates are YYYYMMDD (optionally with a time). Extract the date part. */
export function parseCompactDate(raw: string): string | null {
  const m = /^\s*(\d{4})(\d{2})(\d{2})/.exec(String(raw ?? ''))
  if (!m) {
    // CAMT can also use YYYY-MM-DD.
    const iso = /^\s*(\d{4})-(\d{2})-(\d{2})/.exec(String(raw ?? ''))
    if (!iso) return null
    const [, y, mo, d] = iso
    return isValidYmd(+y!, +mo!, +d!) ? `${y}-${mo}-${d}` : null
  }
  const [, y, mo, d] = m
  return isValidYmd(+y!, +mo!, +d!) ? `${y}-${mo}-${d}` : null
}
