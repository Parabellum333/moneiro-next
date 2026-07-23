import { fromMinorUnits, roundToDecimals, toMinorUnits } from '@/features/finance/money'
import { generateSchedule } from './amortizationEngine'
import type { ScheduleInput } from './amortizationEngine'

/**
 * Prepayment simulator — pure and side-effect free. It NEVER records a payment
 * or touches real transactions; it only compares projected schedules. Results
 * are estimates.
 */

export type PrepaymentMode = 'reduce_term' | 'reduce_payment'
export type PenaltyType = 'none' | 'percent' | 'fixed'

export interface PrepaymentOptions {
  mode: PrepaymentMode
  /** Extra amount (one-time, or per-instalment when recurring). */
  extra: string
  recurring: boolean
  penaltyType: PenaltyType
  penaltyValue: string | null
}

export interface PrepaymentComparison {
  baseInstallments: number
  newInstallments: number
  installmentsSaved: number
  baseTotalInterest: string
  newTotalInterest: string
  interestSaved: string
  basePayoffDate: string | null
  newPayoffDate: string | null
  basePayment: string
  newPayment: string
  penalty: string
  /** interest saved minus the prepayment penalty. */
  netSaving: string
  assumptions: string[]
}

const CAP = 2000

function sub(a: string, b: string): string {
  return fromMinorUnits(toMinorUnits(a) - toMinorUnits(b))
}
function penaltyOn(extra: string, opts: PrepaymentOptions, decimals: number): string {
  if (opts.penaltyType === 'fixed') return roundToDecimals(opts.penaltyValue ?? '0', decimals)
  if (opts.penaltyType === 'percent') {
    const pct = toMinorUnits(opts.penaltyValue ?? '0')
    // extra × pct%. Both are scale-4, and pct is a percentage, so divide by
    // 100 × 1e4 = 1e6 to land back on scale-4 minor units.
    const amt = (toMinorUnits(extra) * pct) / 1_000_000n
    return roundToDecimals(fromMinorUnits(amt), decimals)
  }
  return '0'
}

export function simulatePrepayment(
  base: ScheduleInput,
  opts: PrepaymentOptions,
): PrepaymentComparison {
  const assumptions = [
    'planning.contract.assumptionEstimate',
    'finance.calc.assumptionNotAdvice',
  ]
  const decimals = base.currencyDecimals
  const baseResult = generateSchedule(base)
  const baseLevel = baseResult.contractualPayment

  let next
  if (opts.mode === 'reduce_payment') {
    // Keep the term, lower the instalment: apply the extra now, re-amortize over
    // the same number of instalments.
    next = generateSchedule({
      ...base,
      principal: sub(base.principal, opts.extra),
    })
  } else if (opts.recurring) {
    // Keep the instalment, add the extra each period → shorter term.
    next = generateSchedule({
      ...base,
      method: 'manual',
      manualPayment: fromMinorUnits(toMinorUnits(baseLevel) + toMinorUnits(opts.extra)),
      installments: CAP,
    })
  } else {
    // One-time extra now, keep paying the base instalment → shorter term.
    next = generateSchedule({
      ...base,
      principal: sub(base.principal, opts.extra),
      method: 'manual',
      manualPayment: baseLevel,
      installments: CAP,
    })
  }

  const penalty = penaltyOn(opts.extra, opts, decimals)
  const interestSaved = sub(baseResult.totalInterest, next.totalInterest)
  const netSaving = sub(interestSaved, penalty)

  return {
    baseInstallments: baseResult.installmentsRemaining,
    newInstallments: next.installmentsRemaining,
    installmentsSaved: Math.max(0, baseResult.installmentsRemaining - next.installmentsRemaining),
    baseTotalInterest: baseResult.totalInterest,
    newTotalInterest: next.totalInterest,
    interestSaved: toMinorUnits(interestSaved) > 0n ? interestSaved : '0.0000',
    basePayoffDate: baseResult.payoffDate,
    newPayoffDate: next.payoffDate,
    basePayment: baseLevel,
    newPayment: next.contractualPayment,
    penalty,
    netSaving,
    assumptions,
  }
}
