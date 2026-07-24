import { normalizeDigits } from './digits'

/**
 * Deterministic date/time detection. Day/month order is only resolved when a
 * component forces it (a value > 12, or a 4-digit year in front); otherwise the
 * date is flagged ambiguous for the user to confirm — never guessed.
 */

export interface DateParse {
  iso?: string
  year?: number
  month?: number
  day?: number
  time?: string
  ambiguous: boolean
  raw: string
  start: number
  end: number
}

const NUMERIC = /(\d{1,4})[./-](\d{1,2})[./-](\d{2,4})/g
const TIME = /\b(\d{1,2}):(\d{2})(?::\d{2})?\b/

function twoDigitYear(y: number): number {
  return y < 100 ? 2000 + y : y
}

function iso(y: number, m: number, d: number): string {
  return `${y.toString().padStart(4, '0')}-${m.toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`
}

function interpret(a: number, b: number, c: number, aLen: number, cLen: number): Omit<DateParse, 'raw' | 'start' | 'end'> {
  // Year-first (e.g. 2026-07-24).
  if (aLen === 4) {
    const year = a
    const month = b
    const day = c
    const valid = month >= 1 && month <= 12 && day >= 1 && day <= 31
    return valid ? { year, month, day, iso: iso(year, month, day), ambiguous: false } : { ambiguous: true }
  }
  const year = twoDigitYear(cLen >= 4 ? c : c)
  // a,b are day/month in some order.
  if (a > 31 || b > 31) return { ambiguous: true }
  if (a > 12 && b <= 12) {
    return { day: a, month: b, year, iso: iso(year, b, a), ambiguous: false }
  }
  if (b > 12 && a <= 12) {
    return { day: b, month: a, year, iso: iso(year, a, b), ambiguous: false }
  }
  if (a <= 12 && b <= 12) {
    // dd/mm vs mm/dd cannot be resolved.
    return { year, ambiguous: true }
  }
  return { ambiguous: true }
}

/** Finds all dates in a line, attaching a time if one appears on the line. */
export function findDates(line: string): DateParse[] {
  const s = normalizeDigits(line)
  const timeMatch = s.match(TIME)
  const time = timeMatch ? `${timeMatch[1]!.padStart(2, '0')}:${timeMatch[2]}` : undefined
  const out: DateParse[] = []
  let m: RegExpExecArray | null
  NUMERIC.lastIndex = 0
  while ((m = NUMERIC.exec(s)) !== null) {
    const a = Number(m[1])
    const b = Number(m[2])
    const c = Number(m[3])
    const parsed = interpret(a, b, c, m[1]!.length, m[3]!.length)
    out.push({ ...parsed, time, raw: m[0], start: m.index, end: m.index + m[0].length })
  }
  return out
}
