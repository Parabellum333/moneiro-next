/**
 * Pure contract-form helpers shared by the contract wizard and its tests. These
 * only convert instalment COUNTS and derive a status flag — they never compute
 * money, so integer `Number` parsing of counts is intentional and safe (money is
 * handled elsewhere as exact decimal strings).
 */

/** Instalments per year for each supported payment frequency. */
export const PERIODS_PER_YEAR: Record<string, number> = {
  weekly: 52,
  biweekly: 26,
  monthly: 12,
  quarterly: 4,
  annually: 1,
}

export type TermMode = 'years' | 'installments'

export interface TermDraft {
  mode: TermMode
  /** Raw instalment count (used when mode = 'installments'). */
  installments: string
  /** Raw years (used when mode = 'years'). */
  years: string
  /** Raw months (used when mode = 'years'). */
  months: string
}

/** Parses a raw count field to a non-negative integer (blank/invalid → 0). */
function count(raw: string): number {
  const v = raw.trim()
  if (v === '') return 0
  const n = Math.trunc(Number(v))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * Deterministic, visible conversion of a term to a number of instalments.
 * In 'installments' mode the count is used directly; in 'years' mode the total
 * months are converted at the frequency's periods-per-year (rounded to nearest).
 */
export function termToInstallments(term: TermDraft, frequency: string): number {
  if (term.mode === 'installments') {
    return count(term.installments)
  }
  const totalMonths = count(term.years) * 12 + count(term.months)
  const perYear = PERIODS_PER_YEAR[frequency] ?? 12
  return Math.round((totalMonths * perYear) / 12)
}

export type ContractStatus = 'incomplete' | 'complete'

export interface ContractCompletenessInput {
  firstPaymentDate: string
  installments: number
  originalPrincipal: string
}

/**
 * A contract is 'complete' only when it can produce a schedule: a first-payment
 * date, at least one instalment and an initial principal. Anything else is
 * 'incomplete' (the data is surfaced, never invented).
 */
export function deriveContractStatus(input: ContractCompletenessInput): ContractStatus {
  const complete =
    input.firstPaymentDate.trim() !== '' &&
    input.installments > 0 &&
    input.originalPrincipal.trim() !== ''
  return complete ? 'complete' : 'incomplete'
}
