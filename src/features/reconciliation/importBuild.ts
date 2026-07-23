import { balanceDelta, canonicalAmount, lineFingerprint } from './parsers/normalize'
import type { ParsedStatement, RawStatementLine } from './parsers/types'
import type { StatementLineInput } from './reconciliationService'

/**
 * Turns parsed statement lines into insert rows and estimates deduplication
 * against fingerprints already stored for the account. The DB is authoritative
 * (unique on account_id+fingerprint); this is only the preview estimate.
 */

export interface BuildContext {
  householdId: string
  importId: string
  accountId: string
  accountCurrency: string
  existingFingerprints: Set<string>
}

export interface DedupPreview {
  newLines: RawStatementLine[]
  newInputs: StatementLineInput[]
  duplicateCount: number
}

export function buildImportLines(parsed: ParsedStatement, ctx: BuildContext): DedupPreview {
  const seenInBatch = new Set<string>()
  const newLines: RawStatementLine[] = []
  const newInputs: StatementLineInput[] = []
  let duplicateCount = 0

  for (const line of parsed.lines) {
    const fingerprint = lineFingerprint(line)
    if (ctx.existingFingerprints.has(fingerprint) || seenInBatch.has(fingerprint)) {
      duplicateCount += 1
      continue
    }
    seenInBatch.add(fingerprint)
    const amount = canonicalAmount(line.amount)
    newLines.push(line)
    newInputs.push({
      householdId: ctx.householdId,
      importId: ctx.importId,
      accountId: ctx.accountId,
      externalId: line.externalId,
      bookingDate: line.bookingDate,
      valueDate: line.valueDate,
      description: line.description,
      merchant: line.merchant,
      reference: line.reference,
      rawAmount: amount,
      balanceDelta: balanceDelta(amount),
      currency: line.currency ?? ctx.accountCurrency,
      balanceAfter: line.balanceAfter,
      fingerprint,
    })
  }
  return { newLines, newInputs, duplicateCount }
}
