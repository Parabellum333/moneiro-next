/**
 * Gate 56 — plan and scenario narratives.
 *
 * Pure structuring over schedule snapshots provided by the caller: every figure
 * arrives precomputed as an exact string and leaves verbatim. This module
 * performs no arithmetic, derives no ratios, offers no guidance, and writes
 * nothing. Uncertainty and source links ride along; anything beyond stored
 * figures stays out.
 */

export interface GoalSnapshot {
  title: string
  targetAmount: string
  reservedAmount: string
  remainingAmount: string
  currency: string
  targetDate: string | null
}

export interface DebtSnapshot {
  annualRate: string
  methodLabelKey: string
  contractualPayment: string
  principalRemaining: string
  estimatedInterest: string
  currency: string
  payoffDate: string | null
}

export interface BudgetSnapshot {
  planned: string
  spentCleared: string
  spentPending: string
  remaining: string
  currency: string
  unconvertedCount: number
}

export interface NarrativeRow {
  readonly labelKey: string
  readonly value: string
}

export interface PlanNarrative {
  readonly titleKey: string
  readonly rows: readonly NarrativeRow[]
  readonly uncertaintyKeys: readonly string[]
  readonly sourceRoute: string
  readonly sourceLabelKey: string
}

function freezeRows(rows: NarrativeRow[]): readonly NarrativeRow[] {
  return Object.freeze(rows.map((r) => Object.freeze(r)))
}

function freezeNarrative(n: PlanNarrative): PlanNarrative {
  return Object.freeze({ ...n, rows: freezeRows([...n.rows]), uncertaintyKeys: Object.freeze([...n.uncertaintyKeys]) })
}

/** Goal progress as stored: target, reserved, remaining — no ratios derived. */
export function narrateGoal(goal: GoalSnapshot): PlanNarrative {
  const rows: NarrativeRow[] = [
    { labelKey: 'ai:facts.goal.target', value: `${goal.targetAmount} ${goal.currency}` },
    { labelKey: 'ai:facts.goal.reserved', value: `${goal.reservedAmount} ${goal.currency}` },
    { labelKey: 'ai:facts.goal.remaining', value: `${goal.remainingAmount} ${goal.currency}` },
  ]
  if (goal.targetDate !== null) {
    rows.push({ labelKey: 'ai:facts.goal.targetDate', value: goal.targetDate })
  }
  return freezeNarrative({
    titleKey: 'ai:facts.goal.title',
    rows,
    uncertaintyKeys: [],
    sourceRoute: '/app/plans?tab=goals',
    sourceLabelKey: 'ai:sources.goalProgress',
  })
}

/** Debt schedule as stored: an estimate, labeled as one. */
export function narrateDebt(debt: DebtSnapshot): PlanNarrative {
  const rows: NarrativeRow[] = [
    { labelKey: 'ai:facts.debt.rateAndMethod', value: `${debt.annualRate}% ${debt.methodLabelKey}` },
    { labelKey: 'ai:facts.debt.payment', value: `${debt.contractualPayment} ${debt.currency}` },
    { labelKey: 'ai:facts.debt.principal', value: `${debt.principalRemaining} ${debt.currency}` },
    { labelKey: 'ai:facts.debt.interest', value: `${debt.estimatedInterest} ${debt.currency}` },
  ]
  if (debt.payoffDate !== null) {
    rows.push({ labelKey: 'ai:facts.debt.payoff', value: debt.payoffDate })
  }
  return freezeNarrative({
    titleKey: 'ai:facts.debt.title',
    rows,
    uncertaintyKeys: ['ai:uncertainties.scheduleEstimate'],
    sourceRoute: '/app/plans?tab=debts',
    sourceLabelKey: 'ai:sources.debtSchedule',
  })
}

/** Budget progress as stored; unconverted rows stay disclosed. */
export function narrateBudget(budget: BudgetSnapshot): PlanNarrative {
  const uncertainties =
    budget.unconvertedCount > 0 ? ['ai:uncertainties.unconvertedRows'] : []
  return freezeNarrative({
    titleKey: 'ai:facts.budget.title',
    rows: [
      { labelKey: 'ai:facts.budget.planned', value: `${budget.planned} ${budget.currency}` },
      { labelKey: 'ai:facts.budget.spentCleared', value: `${budget.spentCleared} ${budget.currency}` },
      { labelKey: 'ai:facts.budget.spentPending', value: `${budget.spentPending} ${budget.currency}` },
      { labelKey: 'ai:facts.budget.remaining', value: `${budget.remaining} ${budget.currency}` },
    ],
    uncertaintyKeys: uncertainties,
    sourceRoute: '/app/plans?tab=budget',
    sourceLabelKey: 'ai:sources.budgetProgress',
  })
}
