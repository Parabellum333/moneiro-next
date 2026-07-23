import { parseCompactDate } from './dates'
import { parseSignedDecimal } from './decimal'
import { emptyMeta, MAX_LINES } from './types'
import type { ParseError, ParsedStatement, RawStatementLine } from './types'

/**
 * CAMT.053 parser — XXE-SAFE. It rejects DOCTYPE / ENTITY / XInclude, never uses
 * a DOM parser, never fetches, caps the node count, and never renders XML as
 * HTML. Pure string extraction; amounts are exact decimal strings, signed from
 * CdtDbtInd (CRDT = money in, DBIT = money out).
 */

const MAX_NODES = MAX_LINES * 60

function firstInner(block: string, tag: string): string | null {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block)
  return m ? m[1]!.trim() || null : null
}
function amountWithCcy(block: string): { amount: string | null; ccy: string | null } {
  const m = /<Amt(?:\s[^>]*?)?\bCcy="([A-Za-z]{3})"[^>]*>([\s\S]*?)<\/Amt>/i.exec(block)
  if (m) return { amount: parseSignedDecimal(m[2]!), ccy: m[1]!.toUpperCase() }
  const plain = firstInner(block, 'Amt')
  return { amount: plain ? parseSignedDecimal(plain) : null, ccy: null }
}
function dateOf(block: string, tag: string): string | null {
  const wrap = firstInner(block, tag)
  if (!wrap) return null
  const d = firstInner(wrap, 'Dt') ?? firstInner(wrap, 'DtTm')
  return d ? parseCompactDate(d) : null
}

export function parseCamt(text: string): ParsedStatement {
  const errors: ParseError[] = []
  const meta = emptyMeta()

  // --- XML safety (XXE / injection) ---
  if (/<!doctype/i.test(text) || /<!entity/i.test(text)) {
    return { format: 'camt', lines: [], errors: [{ row: 0, message: 'XML DOCTYPE/entities are not allowed' }], meta }
  }
  if (/<\w+:include\b/i.test(text) || /\bxmlns:xi\b/i.test(text)) {
    return { format: 'camt', lines: [], errors: [{ row: 0, message: 'XInclude is not allowed' }], meta }
  }
  if ((text.match(/</g) ?? []).length > MAX_NODES) {
    return { format: 'camt', lines: [], errors: [{ row: 0, message: 'the XML file has too many nodes' }], meta }
  }
  if (!/<(?:\w+:)?Document\b/i.test(text) && !/BkToCstmrStmt/i.test(text)) {
    return { format: 'camt', lines: [], errors: [{ row: 0, message: 'not a recognizable CAMT.053 file' }], meta }
  }

  // Account currency.
  const acct = /<Acct>([\s\S]*?)<\/Acct>/i.exec(text)?.[1] ?? ''
  meta.currency = firstInner(acct, 'Ccy')

  // Balances: OPBD = opening, CLBD = closing.
  for (const b of text.matchAll(/<Bal>([\s\S]*?)<\/Bal>/gi)) {
    const block = b[1]!
    const code = firstInner(block, 'Cd')
    const { amount } = amountWithCcy(block)
    if (!amount) continue
    const signed = /(?:^|>)DBIT(?:<|$)/i.test(firstInner(block, 'CdtDbtInd') ?? '') ? negate(amount) : amount
    if (code === 'OPBD' || code === 'PRCD') meta.openingBalance = signed
    else if (code === 'CLBD' || code === 'CLAV') meta.closingBalance = signed
  }

  const lines: RawStatementLine[] = []
  const entries = [...text.matchAll(/<Ntry>([\s\S]*?)<\/Ntry>/gi)]
  entries.forEach((e, idx) => {
    const block = e[1]!
    const { amount, ccy } = amountWithCcy(block)
    const ind = (firstInner(block, 'CdtDbtInd') ?? '').toUpperCase()
    const date = dateOf(block, 'BookgDt')
    if (amount == null || date == null || (ind !== 'CRDT' && ind !== 'DBIT')) {
      errors.push({ row: idx + 1, message: 'CAMT entry missing amount, date or credit/debit indicator' })
      return
    }
    const signed = ind === 'DBIT' ? negate(amount) : amount
    const rmt = firstInner(block, 'Ustrd')
    const creditor = (() => {
      const cd = /<Cdtr>([\s\S]*?)<\/Cdtr>/i.exec(block)?.[1]
      const db = /<Dbtr>([\s\S]*?)<\/Dbtr>/i.exec(block)?.[1]
      return firstInner(cd ?? '', 'Nm') ?? firstInner(db ?? '', 'Nm')
    })()
    lines.push({
      externalId: firstInner(block, 'AcctSvcrRef') ?? firstInner(block, 'NtryRef'),
      bookingDate: date,
      valueDate: dateOf(block, 'ValDt'),
      description: rmt ?? creditor ?? '(no description)',
      merchant: creditor,
      reference: firstInner(block, 'NtryRef') ?? firstInner(block, 'AcctSvcrRef'),
      amount: signed,
      currency: ccy ?? meta.currency,
      balanceAfter: null,
    })
  })

  if (lines.length === 0 && errors.length === 0) {
    errors.push({ row: 0, message: 'no entries found in the CAMT file' })
  }
  return { format: 'camt', lines, errors, meta }
}

function negate(a: string): string {
  return a.startsWith('-') ? a.slice(1) : a === '0' ? '0' : `-${a}`
}
