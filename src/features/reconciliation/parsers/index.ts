import { parseCamt } from './camt'
import { parseOfx } from './ofx'
import { parseQif } from './qif'
import { MAX_LINES } from './types'
import type { ParsedStatement, StatementFormat } from './types'

export * from './types'
export * from './decimal'
export * from './dates'
export * from './csv'
export { parseOfx } from './ofx'
export { parseQif } from './qif'
export { parseCamt } from './camt'
export * from './normalize'
export * from './fileHash'

/** Best-effort format detection from the filename extension, then the content. */
export function detectFormat(filename: string, text: string): StatementFormat | null {
  const ext = filename.toLowerCase().split('.').pop() ?? ''
  if (ext === 'ofx' || ext === 'qfx') return 'ofx'
  if (ext === 'qif') return 'qif'
  if (ext === 'xml') return 'camt'
  if (ext === 'csv' || ext === 'txt') return 'csv'
  // Content sniffing when the extension is unhelpful.
  const head = text.slice(0, 4096)
  if (/OFXHEADER|<OFX>/i.test(head)) return 'ofx'
  if (/BkToCstmrStmt|<(?:\w+:)?Document\b/i.test(head)) return 'camt'
  if (/^!Type:/im.test(head)) return 'qif'
  if (head.includes(',') || head.includes(';') || head.includes('\t')) return 'csv'
  return null
}

/**
 * Caps the number of lines to MAX_LINES, recording a truncation error so the UI
 * can surface it (never silently drops rows).
 */
export function enforceLineLimit(parsed: ParsedStatement): ParsedStatement {
  if (parsed.lines.length <= MAX_LINES) return parsed
  return {
    ...parsed,
    lines: parsed.lines.slice(0, MAX_LINES),
    errors: [
      ...parsed.errors,
      { row: MAX_LINES, message: `file exceeds ${MAX_LINES} lines; only the first ${MAX_LINES} were imported` },
    ],
  }
}

/** Parses the non-CSV formats (CSV needs an interactive column mapping). */
export function parseByFormat(format: Exclude<StatementFormat, 'csv'>, text: string, dateFormat = 'DD/MM/YYYY'): ParsedStatement {
  switch (format) {
    case 'ofx': return enforceLineLimit(parseOfx(text))
    case 'qif': return enforceLineLimit(parseQif(text, dateFormat))
    case 'camt': return enforceLineLimit(parseCamt(text))
  }
}
