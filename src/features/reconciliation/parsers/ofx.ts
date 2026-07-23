import { parseCompactDate } from './dates'
import { parseSignedDecimal } from './decimal'
import { emptyMeta } from './types'
import type { ParseError, ParsedStatement, RawStatementLine } from './types'

/**
 * OFX / QFX parser (SGML and XML) — pure string extraction, NO XML DOM, so no
 * external entities and no network. TRNAMT is already bank-signed (+ credit / −
 * debit). FITID becomes external_id; the full account number is never captured.
 */

/** Reads a leaf value: everything after <TAG> up to the next '<' or newline. */
function field(block: string, tag: string): string | null {
  const re = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i')
  const m = re.exec(block)
  return m ? m[1]!.trim() || null : null
}

export function parseOfx(text: string): ParsedStatement {
  const errors: ParseError[] = []
  const meta = emptyMeta()
  if (!/<OFX>|OFXHEADER/i.test(text)) {
    return { format: 'ofx', lines: [], errors: [{ row: 0, message: 'not a recognizable OFX/QFX file' }], meta }
  }

  meta.currency = field(text, 'CURDEF')
  // Ledger balance (closing) if present.
  const ledger = /<LEDGERBAL>([\s\S]*?)<\/LEDGERBAL>/i.exec(text)?.[1] ?? text
  meta.closingBalance = parseSignedDecimal(field(ledger, 'BALAMT') ?? '')
  const asOf = field(ledger, 'DTASOF')
  if (asOf) meta.periodEnd = parseCompactDate(asOf)

  // Extract each <STMTTRN>…</STMTTRN> (XML) or up to the next STMTTRN / list end (SGML).
  const blocks = [...text.matchAll(/<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|<\/BANKTRANLIST>|<\/CCSTMTRS>|$)/gi)]
  const lines: RawStatementLine[] = []
  blocks.forEach((b, idx) => {
    const block = b[1]!
    const amount = parseSignedDecimal(field(block, 'TRNAMT') ?? '')
    const date = parseCompactDate(field(block, 'DTPOSTED') ?? '')
    if (amount == null || date == null) {
      errors.push({ row: idx + 1, message: 'OFX transaction missing amount or date' })
      return
    }
    const name = field(block, 'NAME')
    const memo = field(block, 'MEMO')
    lines.push({
      externalId: field(block, 'FITID'),
      bookingDate: date,
      valueDate: (() => { const d = field(block, 'DTAVAIL') ?? field(block, 'DTUSER'); return d ? parseCompactDate(d) : null })(),
      description: name ?? memo ?? '(no description)',
      merchant: name,
      reference: field(block, 'CHECKNUM') ?? memo,
      amount,
      currency: field(block, 'CURSYM') ?? meta.currency,
      balanceAfter: null,
    })
  })

  if (lines.length === 0 && errors.length === 0) {
    errors.push({ row: 0, message: 'no transactions found in the OFX file' })
  }
  return { format: 'ofx', lines, errors, meta }
}
