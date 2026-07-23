import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'

/**
 * Exact (BigInt, no float) math for the manual many-to-many allocation editor.
 * Mirrors the server validation in confirm_statement_allocations so the UI can
 * disable an invalid confirm before the round-trip.
 */

export interface AllocationRow {
  transactionId: string
  /** Positive magnitude, decimal string. */
  amount: string
  /** The transaction's signed effect on the account, decimal string. */
  effect: string
}

export interface AllocationSummary {
  lineAbs: string
  allocatedTotal: string
  /** lineAbs − allocatedTotal (may be negative when over-allocated). */
  remaining: string
  /** max(0, allocatedTotal − lineAbs). */
  overAllocatedBy: string
  isOverAllocated: boolean
  isComplete: boolean
  /** transactionIds whose allocation exceeds |effect| on the account. */
  perTxOver: string[]
  /** True when it is safe to confirm (no over-allocation, every amount > 0). */
  valid: boolean
}

export function absStr(v: string): string {
  const m = toMinorUnits(v)
  return fromMinorUnits(m < 0n ? -m : m)
}

export function summarizeAllocations(lineBalanceDelta: string, rows: AllocationRow[]): AllocationSummary {
  const lineAbs = absStr(lineBalanceDelta)
  const lineMinor = toMinorUnits(lineAbs)
  const amounts = rows.map((r) => (r.amount.trim() === '' ? '0' : r.amount))
  const allocMinor = amounts.reduce((acc, a) => acc + toMinorUnits(a), 0n)
  const allocatedTotal = fromMinorUnits(allocMinor)
  const over = allocMinor - lineMinor

  const perTxOver: string[] = []
  let anyNonPositive = false
  for (const r of rows) {
    const a = toMinorUnits(r.amount.trim() === '' ? '0' : r.amount)
    if (a <= 0n) anyNonPositive = true
    if (a > toMinorUnits(absStr(r.effect))) perTxOver.push(r.transactionId)
  }

  const isOver = over > 0n
  return {
    lineAbs,
    allocatedTotal,
    remaining: fromMinorUnits(lineMinor - allocMinor),
    overAllocatedBy: fromMinorUnits(over > 0n ? over : 0n),
    isOverAllocated: isOver,
    isComplete: allocMinor === lineMinor,
    perTxOver,
    valid: !isOver && perTxOver.length === 0 && !anyNonPositive,
  }
}
