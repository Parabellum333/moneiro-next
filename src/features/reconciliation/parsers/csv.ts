import { parseDate } from './dates'
import { parseMagnitude, parseSignedDecimal } from './decimal'
import type { DecimalOptions } from './decimal'
import { emptyMeta } from './types'
import type { ParseError, ParsedStatement, RawStatementLine } from './types'

/**
 * CSV statement parser — two stages: parse the raw structure (delimiter, quotes,
 * BOM, embedded newlines), then map rows to normalized lines using an explicit
 * column mapping and sign convention. The debit/credit meaning is never guessed;
 * the user confirms it. Amounts are exact decimal strings (no float).
 */

export type Delimiter = ',' | ';' | '\t'

/** Detects the most likely delimiter from the first non-empty line. */
export function detectDelimiter(text: string): Delimiter {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/).find((l) => l.trim() !== '') ?? ''
  const counts: Record<Delimiter, number> = {
    ',': (firstLine.match(/,/g) ?? []).length,
    ';': (firstLine.match(/;/g) ?? []).length,
    '\t': (firstLine.match(/\t/g) ?? []).length,
  }
  return (Object.entries(counts).sort((a, b) => b[1] - a[1])[0]![0] as Delimiter) || ','
}

/** Parses CSV text into a matrix of string cells (RFC-4180-ish, quotes handled). */
export function parseCsvRows(text: string, delimiter: Delimiter): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 2; continue }
        inQuotes = false; i += 1; continue
      }
      field += c; i += 1; continue
    }
    if (c === '"') { inQuotes = true; i += 1; continue }
    if (c === delimiter) { row.push(field); field = ''; i += 1; continue }
    if (c === '\r') { i += 1; continue }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 1; continue }
    field += c; i += 1
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row) }
  // Drop fully-empty rows.
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''))
}

export type SignMode = 'signed' | 'debit_credit'

export interface CsvColumnMap {
  bookingDate: number
  valueDate?: number | null
  /** For 'signed'. */
  amount?: number | null
  /** For 'debit_credit'. */
  debit?: number | null
  credit?: number | null
  description?: number | null
  merchant?: number | null
  reference?: number | null
  externalId?: number | null
  balanceAfter?: number | null
  currency?: number | null
}

export interface CsvMapping extends DecimalOptions {
  hasHeader: boolean
  dateFormat: string
  signMode: SignMode
  /** When true, a positive amount means money OUT (some banks) — the delta is negated. */
  invertSign?: boolean
  /** UI/orchestration only — the delimiter used to split rows (parser takes it separately). */
  delimiter?: Delimiter
  columns: CsvColumnMap
}

function cell(row: string[], idx: number | null | undefined): string {
  return idx == null || idx < 0 ? '' : (row[idx] ?? '').trim()
}

/** Maps parsed rows into normalized lines (bank-sign amount = money-in positive). */
export function mapCsvRows(rows: string[][], mapping: CsvMapping): ParsedStatement {
  const opts: DecimalOptions = {
    decimalSeparator: mapping.decimalSeparator,
    thousandsSeparator: mapping.thousandsSeparator,
  }
  const body = mapping.hasHeader ? rows.slice(1) : rows
  const lines: RawStatementLine[] = []
  const errors: ParseError[] = []

  body.forEach((row, idx) => {
    const rowNo = idx + 1 + (mapping.hasHeader ? 1 : 0)
    const dateRaw = cell(row, mapping.columns.bookingDate)
    const bookingDate = parseDate(dateRaw, mapping.dateFormat)
    if (!bookingDate) {
      errors.push({ row: rowNo, message: `invalid or ambiguous date: "${dateRaw}"` })
      return
    }
    let amount: string | null
    if (mapping.signMode === 'debit_credit') {
      const debit = parseMagnitude(cell(row, mapping.columns.debit), opts)
      const credit = parseMagnitude(cell(row, mapping.columns.credit), opts)
      if (debit == null && credit == null) {
        errors.push({ row: rowNo, message: 'no debit or credit amount' })
        return
      }
      // credit = money in (+), debit = money out (−).
      const c = credit ?? '0'
      const d = debit ?? '0'
      amount = subtract(c, d)
    } else {
      amount = parseSignedDecimal(cell(row, mapping.columns.amount), opts)
      if (amount == null) {
        errors.push({ row: rowNo, message: `invalid amount: "${cell(row, mapping.columns.amount)}"` })
        return
      }
    }
    if (mapping.invertSign) amount = negate(amount)

    const valueRaw = cell(row, mapping.columns.valueDate)
    lines.push({
      externalId: cell(row, mapping.columns.externalId) || null,
      bookingDate,
      valueDate: valueRaw ? parseDate(valueRaw, mapping.dateFormat) : null,
      description: cell(row, mapping.columns.description) || cell(row, mapping.columns.merchant) || '(no description)',
      merchant: cell(row, mapping.columns.merchant) || null,
      reference: cell(row, mapping.columns.reference) || null,
      amount,
      currency: cell(row, mapping.columns.currency) || null,
      balanceAfter: parseSignedDecimal(cell(row, mapping.columns.balanceAfter), opts),
    })
  })

  return { format: 'csv', lines, errors, meta: emptyMeta() }
}

// Exact string arithmetic on canonical decimals (scale-4 minor units).
function toMinor(v: string): bigint {
  const neg = v.startsWith('-')
  const [int = '0', frac = ''] = v.replace('-', '').split('.')
  const scaled = BigInt(int) * 10_000n + BigInt((frac + '0000').slice(0, 4))
  return neg ? -scaled : scaled
}
function fromMinor(v: bigint): string {
  const neg = v < 0n
  const abs = neg ? -v : v
  const int = abs / 10_000n
  const frac = (abs % 10_000n).toString().padStart(4, '0').replace(/0+$/, '')
  const s = frac ? `${int}.${frac}` : `${int}`
  return neg && v !== 0n ? `-${s}` : s
}
function subtract(a: string, b: string): string {
  return fromMinor(toMinor(a) - toMinor(b))
}
function negate(a: string): string {
  return fromMinor(-toMinor(a))
}
