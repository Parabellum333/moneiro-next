/**
 * Gate 62 — reviewable local automations.
 *
 * Pure rule model with dry-run, idempotency, conflicts, and an audit trail.
 * Rules propose `notify`/`suggest_review` actions only — they never write,
 * never move money, and never run unattended: the caller reviews proposed
 * actions and applies them through its own explicit path. No server state
 * is needed (persisting executable rules server-side would widen the very
 * blast radius this gate forbids), so there is no migration here. The
 * caller persists the audit entries it keeps.
 */

export type AutomationTrigger =
  | { kind: 'reminder_due'; reminderId: string }
  | { kind: 'spend_flagged'; transactionId: string }

export type AutomationActionKind = 'notify' | 'suggest_review'

export interface AutomationRule {
  readonly id: string
  readonly name: string
  readonly enabled: boolean
  readonly trigger: AutomationTrigger
  readonly action: AutomationActionKind
  readonly message: string
}

export interface AutomationContext {
  readonly dueReminderIds: readonly string[]
  readonly flaggedTransactionIds: readonly string[]
  /**
   * Occurrence marker per trigger target id (e.g. a recurring reminder's
   * due instant). It joins the idempotency key, so the next occurrence of
   * the same reminder is proposed again while a repeat of the same
   * occurrence stays skipped.
   */
  readonly occurrences?: Readonly<Record<string, string>>
}

export interface ProposedAction {
  readonly ruleId: string
  readonly action: AutomationActionKind
  readonly message: string
  readonly idempotencyKey: string
}

export interface AutomationRunEntry {
  readonly ruleId: string
  readonly at: string
  readonly idempotencyKey: string
  readonly proposed: number
  readonly appliedByCaller: boolean
}

export function enableRule(rule: AutomationRule): AutomationRule {
  return { ...rule, enabled: true }
}

export function disableRule(rule: AutomationRule): AutomationRule {
  return { ...rule, enabled: false }
}

function triggerFires(trigger: AutomationTrigger, context: AutomationContext): boolean {
  if (trigger.kind === 'reminder_due') return context.dueReminderIds.includes(trigger.reminderId)
  return context.flaggedTransactionIds.includes(trigger.transactionId)
}

/**
 * Dry-run: evaluates enabled rules against the context and proposes
 * actions with idempotency keys. Already-seen keys are skipped, so a
 * repeated run proposes nothing twice. Nothing is applied here.
 */
export function dryRun(
  rules: readonly AutomationRule[],
  context: AutomationContext,
  seenKeys: ReadonlySet<string>,
): ProposedAction[] {
  const proposed: ProposedAction[] = []
  for (const rule of rules) {
    if (!rule.enabled) continue
    if (!triggerFires(rule.trigger, context)) continue
    const target = rule.trigger.kind === 'reminder_due' ? rule.trigger.reminderId : rule.trigger.transactionId
    const occurrence = context.occurrences?.[target]
    const idempotencyKey = `${rule.id}:${rule.trigger.kind}:${target}${occurrence ? `@${occurrence}` : ''}`
    if (seenKeys.has(idempotencyKey)) continue
    proposed.push({ ruleId: rule.id, action: rule.action, message: rule.message, idempotencyKey })
  }
  return proposed
}

/** Two enabled rules firing on the same trigger with the same action conflict. */
export function findConflicts(rules: readonly AutomationRule[]): string[][] {
  const signature = (r: AutomationRule): string =>
    `${r.trigger.kind}:${r.trigger.kind === 'reminder_due' ? r.trigger.reminderId : r.trigger.transactionId}:${r.action}`
  const bySignature = new Map<string, string[]>()
  for (const rule of rules) {
    if (!rule.enabled) continue
    const list = bySignature.get(signature(rule)) ?? []
    list.push(rule.id)
    bySignature.set(signature(rule), list)
  }
  return [...bySignature.values()].filter((ids) => ids.length > 1)
}

/** Appends a run entry. The trail is append-only; callers persist it. */
export function logRun(
  trail: readonly AutomationRunEntry[],
  entry: AutomationRunEntry,
): readonly AutomationRunEntry[] {
  return Object.freeze([...trail, Object.freeze(entry)])
}
