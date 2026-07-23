import { COMMON_DATE_FORMATS } from './parsers/dates'
import type { CsvColumnMap, CsvMapping, Delimiter, SignMode } from './parsers/csv'

/**
 * Pure serialization between a CSV mapping and a stored profile. A profile keeps
 * ONLY the shape of the columns — each statement field maps to a column NAME
 * (the header text) or a positional token "#<index>" for header-less files. No
 * statement data is ever stored. This makes a profile portable across files.
 */

export type SignConvention = 'signed' | 'signed_inverted' | 'debit_credit'

export const COLUMN_FIELDS = [
  'bookingDate', 'valueDate', 'amount', 'debit', 'credit',
  'description', 'merchant', 'reference', 'externalId', 'balanceAfter', 'currency',
] as const
export type ColumnField = (typeof COLUMN_FIELDS)[number]

export interface ProfileConfig {
  delimiter: Delimiter
  encoding: string
  hasHeader: boolean
  dateFormat: string
  decimalSeparator: '.' | ','
  thousandsSeparator: '.' | ',' | ' ' | null
  signConvention: SignConvention
  columnMapping: Record<string, string>
}

export function signConventionFromMapping(m: CsvMapping): SignConvention {
  if (m.signMode === 'debit_credit') return 'debit_credit'
  return m.invertSign ? 'signed_inverted' : 'signed'
}

export function signConventionToMapping(sc: SignConvention): { signMode: SignMode; invertSign: boolean } {
  if (sc === 'debit_credit') return { signMode: 'debit_credit', invertSign: false }
  return { signMode: 'signed', invertSign: sc === 'signed_inverted' }
}

/** Field → column-token map (header name, or "#index" when there is no header). */
export function columnsToTokens(m: CsvMapping, headerRow: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of COLUMN_FIELDS) {
    const idx = m.columns[f]
    if (idx == null || idx < 0) continue
    const name = m.hasHeader ? (headerRow[idx] ?? '').trim() : ''
    out[f] = name || `#${idx}`
  }
  return out
}

/** Resolves stored tokens back to column indices against the current file. */
export function tokensToColumns(tokens: Record<string, unknown>, headerRow: string[]): CsvColumnMap {
  const cols: Record<string, number | null> = { bookingDate: 0 }
  for (const f of COLUMN_FIELDS) {
    const tok = tokens[f]
    if (typeof tok !== 'string') continue
    let idx: number | null = null
    if (tok.startsWith('#')) {
      const n = Number(tok.slice(1))
      idx = Number.isInteger(n) && n >= 0 ? n : null
    } else {
      const i = headerRow.findIndex((h) => h.trim().toLowerCase() === tok.trim().toLowerCase())
      idx = i >= 0 ? i : null
    }
    cols[f] = idx
  }
  return cols as unknown as CsvColumnMap
}

/** Builds a full CsvMapping from a stored profile config + the current header. */
export function profileToMapping(cfg: ProfileConfig, headerRow: string[]): CsvMapping {
  const sign = signConventionToMapping(cfg.signConvention)
  return {
    hasHeader: cfg.hasHeader,
    dateFormat: COMMON_DATE_FORMATS.includes(cfg.dateFormat as (typeof COMMON_DATE_FORMATS)[number])
      ? cfg.dateFormat
      : cfg.dateFormat,
    signMode: sign.signMode,
    invertSign: sign.invertSign,
    delimiter: cfg.delimiter,
    decimalSeparator: cfg.decimalSeparator,
    thousandsSeparator: cfg.thousandsSeparator ?? undefined,
    columns: tokensToColumns(cfg.columnMapping, headerRow),
  }
}

/** Extracts a storable profile config from a mapping + the current header. */
export function mappingToProfileConfig(m: CsvMapping, headerRow: string[], encoding = 'utf-8'): ProfileConfig {
  return {
    delimiter: m.delimiter ?? ',',
    encoding,
    hasHeader: m.hasHeader,
    dateFormat: m.dateFormat,
    decimalSeparator: m.decimalSeparator ?? '.',
    thousandsSeparator: m.thousandsSeparator == null || m.thousandsSeparator === '' ? null : (m.thousandsSeparator as '.' | ',' | ' '),
    signConvention: signConventionFromMapping(m),
    columnMapping: columnsToTokens(m, headerRow),
  }
}

/** A stable signature for deduplicating profiles by their configuration. */
export function configSignature(cfg: ProfileConfig): string {
  const ordered: Record<string, string> = {}
  for (const f of COLUMN_FIELDS) if (cfg.columnMapping[f]) ordered[f] = cfg.columnMapping[f]!
  return JSON.stringify({
    d: cfg.delimiter,
    h: cfg.hasHeader,
    df: cfg.dateFormat,
    ds: cfg.decimalSeparator,
    ts: cfg.thousandsSeparator,
    sc: cfg.signConvention,
    cm: ordered,
  })
}
