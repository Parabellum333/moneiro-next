/**
 * Shared types for the local (browser) statement parsers. Every parser is pure
 * and runs client-side; the raw file is never uploaded. Amounts are exact
 * decimal STRINGS (never float); dates are normalized to YYYY-MM-DD.
 */

export type StatementFormat = 'csv' | 'ofx' | 'qif' | 'camt'

/** A raw parsed line, in the file's own sign convention (before Moneiro-sign
 *  normalization). `amount` is a signed exact decimal string. */
export interface RawStatementLine {
  externalId: string | null
  bookingDate: string // YYYY-MM-DD
  valueDate: string | null
  description: string
  merchant: string | null
  reference: string | null
  /** Signed amount (bank convention: + credit / money in, − debit / money out). */
  amount: string
  currency: string | null
  balanceAfter: string | null
}

export interface ParseError {
  /** 1-based source row (0 for file-level errors). */
  row: number
  message: string
}

export interface StatementMeta {
  currency: string | null
  openingBalance: string | null
  closingBalance: string | null
  periodStart: string | null
  periodEnd: string | null
}

export interface ParsedStatement {
  format: StatementFormat
  lines: RawStatementLine[]
  errors: ParseError[]
  meta: StatementMeta
}

export function emptyMeta(): StatementMeta {
  return { currency: null, openingBalance: null, closingBalance: null, periodStart: null, periodEnd: null }
}

/** Safety limits (also enforced by the wizard before parsing). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_LINES = 50_000
