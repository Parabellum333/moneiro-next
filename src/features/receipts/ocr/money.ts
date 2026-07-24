import { normalizeDigits } from './digits'

/**
 * Locale-aware money parsing that NEVER uses parseFloat/Number — it assembles a
 * canonical decimal STRING (compatible with the app's BigInt money utils). It
 * distinguishes decimal vs thousands separators using the count/grouping and a
 * locale hint, and refuses tokens that are not plausible money.
 */

export type DecimalHint = '.' | ','

const CANONICAL_RE = /^\d{1,15}(\.\d{1,4})?$/

/** Matched money-like token with its offsets in the (digit-normalized) line. */
export interface MoneyMatch {
  raw: string
  start: number
  end: number
}

function decideSingle(core: string, sep: DecimalHint, hint: DecimalHint): [string, string] {
  const parts = core.split(sep)
  const groups = parts.length - 1
  const last = parts[parts.length - 1]!
  const joined = parts.join('')
  if (groups >= 2) return [joined, ''] // 1,234,567 → grouping
  // Exactly one separator.
  if (last.length === 3) {
    // 3 digits after → ambiguous: decimal only if this IS the locale decimal sep.
    return sep === hint ? [parts[0]!, last] : [joined, '']
  }
  if (last.length >= 1 && last.length <= 4) return [parts[0]!, last] // decimal
  return [joined, ''] // long trailing run → treat as grouping
}

/**
 * Parses one money token to a canonical decimal string (e.g. '1234.56'), or null
 * if it is not plausible money. `hint` is the locale's decimal separator.
 */
export function parseMoneyToken(raw: string, hint: DecimalHint = '.'): string | null {
  const t = normalizeDigits(raw)
  // Numeric core: strip thousands spaces between digits first.
  const collapsed = t.replace(/(\d)[\s ](?=\d)/g, '$1')
  const m = collapsed.match(/-?\d[\d.,]*\d|-?\d/)
  if (!m) return null
  let core = m[0]!
  const neg = core.startsWith('-')
  core = core.replace(/-/g, '')

  const hasDot = core.includes('.')
  const hasComma = core.includes(',')
  let intStr: string
  let fracStr: string

  if (hasDot && hasComma) {
    const sep: DecimalHint = core.lastIndexOf('.') > core.lastIndexOf(',') ? '.' : ','
    const idx = core.lastIndexOf(sep)
    intStr = core.slice(0, idx).replace(/[.,]/g, '')
    fracStr = core.slice(idx + 1).replace(/[.,]/g, '')
  } else if (hasComma) {
    ;[intStr, fracStr] = decideSingle(core, ',', hint)
  } else if (hasDot) {
    ;[intStr, fracStr] = decideSingle(core, '.', hint)
  } else {
    intStr = core
    fracStr = ''
  }

  const intClean = intStr.replace(/^0+(?=\d)/, '') || '0'
  const canonical = fracStr ? `${intClean}.${fracStr}` : intClean
  if (!CANONICAL_RE.test(canonical)) return null
  return neg ? `-${canonical}` : canonical
}

/** Finds all money-like tokens (with offsets) in a line, digit-normalized. */
export function findMoneyMatches(line: string): MoneyMatch[] {
  const normalized = normalizeDigits(line)
  const re = /-?\d[\d.,  ]*\d|\d/g
  const out: MoneyMatch[] = []
  let match: RegExpExecArray | null
  while ((match = re.exec(normalized)) !== null) {
    const raw = match[0]
    // Require at least one digit; skip pure separators.
    if (/\d/.test(raw)) out.push({ raw, start: match.index, end: match.index + raw.length })
  }
  return out
}
