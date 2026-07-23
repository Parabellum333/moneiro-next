import type { RawStatementLine } from './types'

/**
 * Sign normalization + deduplication fingerprint.
 *
 * Parser `amount` is expressed so that a POSITIVE value increases the account's
 * Moneiro balance (money in for an asset; debt reduced for a liability). The
 * user confirms/inverts this in the wizard — it is never guessed. The Moneiro
 * balance_delta is therefore just that amount; only the human description
 * differs between asset and liability accounts.
 */

export type AccountKind = 'asset' | 'liability'

export interface SignDescription {
  /** Money direction from the account holder's perspective. */
  direction: 'in' | 'out' | 'zero'
  /** For liabilities: does this grow or shrink the debt? */
  debtEffect?: 'increase' | 'decrease'
}

/** The normalized Moneiro balance delta equals the sign-corrected amount. */
export function balanceDelta(amount: string): string {
  return normalizeZero(amount)
}

/** Explains what a signed amount means for this account kind (for the preview). */
export function describeSign(amount: string, kind: AccountKind): SignDescription {
  const sign = signOf(amount)
  if (sign === 0) return { direction: 'zero' }
  const direction = sign > 0 ? 'in' : 'out'
  if (kind === 'liability') {
    // Balance rises (+) → debt shrinks; balance falls (−) → debt grows.
    return { direction, debtEffect: sign > 0 ? 'decrease' : 'increase' }
  }
  return { direction }
}

/**
 * Deterministic dedup fingerprint, aligned with the 3C.5a unique index on
 * (account_id, fingerprint). Prefers a stable bank id (external_id); otherwise
 * a canonical (date, amount, description) triple. Amount is canonicalized so
 * "10.50" and "10.5" collapse together.
 */
export function lineFingerprint(line: Pick<RawStatementLine, 'externalId' | 'bookingDate' | 'amount' | 'description'>): string {
  if (line.externalId && line.externalId.trim() !== '') {
    return `ext:${line.externalId.trim().toLowerCase()}`
  }
  const desc = (line.description ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
  return `dat:${line.bookingDate}|${canonicalAmount(line.amount)}|${desc}`
}

// --- helpers ---
function signOf(v: string): number {
  const c = canonicalAmount(v)
  if (c === '0') return 0
  return c.startsWith('-') ? -1 : 1
}
function normalizeZero(v: string): string {
  return canonicalAmount(v)
}
/** Canonicalizes a decimal string: trims trailing zeros, collapses -0 → 0. */
export function canonicalAmount(v: string): string {
  const s = String(v ?? '').trim()
  if (s === '' ) return '0'
  const neg = s.startsWith('-')
  const [intRaw = '0', fracRaw = ''] = s.replace(/^[-+]/, '').split('.')
  const int = intRaw.replace(/^0+(?=\d)/, '') || '0'
  const frac = fracRaw.replace(/0+$/, '')
  const body = frac ? `${int}.${frac}` : int
  return neg && body !== '0' ? `-${body}` : body
}
