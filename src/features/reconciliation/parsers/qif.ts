import { parseDate } from './dates'
import { parseSignedDecimal } from './decimal'
import { emptyMeta } from './types'
import type { ParseError, ParsedStatement, RawStatementLine } from './types'

/**
 * QIF parser. Records end with '^'. Fields: D date, T amount (signed), P payee,
 * M memo, N number/reference, C cleared. The date format is explicit (ambiguous
 * dates are never guessed). Amounts are exact decimal strings.
 */

export function parseQif(text: string, dateFormat: string): ParsedStatement {
  const errors: ParseError[] = []
  const meta = emptyMeta()
  const lines: RawStatementLine[] = []

  const rawLines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  let cur: Record<string, string> = {}
  let recordNo = 0

  const flush = () => {
    if (Object.keys(cur).length === 0) return
    recordNo += 1
    const date = cur.D ? parseDate(cur.D, dateFormat) : null
    const amount = cur.T != null ? parseSignedDecimal(cur.T) : null
    if (date == null || amount == null) {
      errors.push({ row: recordNo, message: 'QIF record missing a valid date or amount' })
      cur = {}
      return
    }
    lines.push({
      externalId: cur.N || null,
      bookingDate: date,
      valueDate: null,
      description: cur.P ?? cur.M ?? '(no description)',
      merchant: cur.P ?? null,
      reference: cur.N ?? cur.M ?? null,
      amount,
      currency: null,
      balanceAfter: null,
    })
    cur = {}
  }

  for (const line of rawLines) {
    if (line.startsWith('!')) continue // type header
    if (line.startsWith('^')) { flush(); continue }
    if (line.trim() === '') continue
    const code = line[0]!
    const value = line.slice(1).trim()
    // Keep the first occurrence of D/T/P/M/N per record.
    if (!(code in cur)) cur[code] = value
    else if (code === 'M') cur.M = `${cur.M} ${value}` // memos can span
  }
  flush()

  if (lines.length === 0 && errors.length === 0) {
    errors.push({ row: 0, message: 'no records found in the QIF file' })
  }
  return { format: 'qif', lines, errors, meta }
}
