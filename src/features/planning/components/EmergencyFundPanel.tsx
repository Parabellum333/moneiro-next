import { useCategories } from '@/features/finance/useFinance'
import { useSetCategoryEssential } from '../usePlanning'
import { useEssentialSpend } from '../useEssentialSpend'
import { EmergencyFundView } from './EmergencyFundView'
import type { SavingsGoalView } from '../model'

interface Props {
  goal: SavingsGoalView
  /** Real current amount (dedicated balance or reserved total), in `goal.currency`. */
  current: string
  canWrite: boolean
}

/**
 * Container for the emergency-fund estimator: it wires the queries and the
 * mutation, and nothing else. Every figure, every state and every word is in
 * `EmergencyFundView`, which is pure — so the dev harness can mount the real
 * view against fixtures and an owner-review capture shows the real component.
 *
 * Premium 1.0 Gate 9b-e-d-b — `useTransactions()` is deliberately absent. That
 * query is household-wide and capped at 100 rows before any essential/date
 * narrowing, so the rows the average needs may never arrive at the client at
 * all (finding F-9b-e-1). `useEssentialSpend()` asks the database for the
 * totals instead.
 */
export function EmergencyFundPanel({ goal, current, canWrite }: Props) {
  const categories = useCategories()
  const setEssential = useSetCategoryEssential()
  const spend = useEssentialSpend()

  return (
    <EmergencyFundView
      goal={goal}
      current={current}
      canWrite={canWrite}
      spend={spend}
      categories={categories.data ?? []}
      onToggleEssential={(categoryId, essential) => setEssential.mutate({ categoryId, essential })}
    />
  )
}
