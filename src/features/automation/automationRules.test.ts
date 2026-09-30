import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  disableRule,
  dryRun,
  enableRule,
  findConflicts,
  logRun,
  type AutomationContext,
  type AutomationRule,
} from './automationRules'

/** Gate 62 — dry-run, idempotency, conflicts, audit trail. */
const rule = (over: Partial<AutomationRule> & { id: string }): AutomationRule => ({
  name: 'Bill nudge',
  enabled: true,
  trigger: { kind: 'reminder_due', reminderId: 'r1' },
  action: 'notify',
  message: 'Bill is due',
  ...over,
})

const context: AutomationContext = { dueReminderIds: ['r1'], flaggedTransactionIds: [] }

describe('automation rules', () => {
  it('dry-run proposes actions for firing enabled rules only', () => {
    const proposed = dryRun(
      [rule({ id: 'a' }), rule({ id: 'b', enabled: false }), rule({ id: 'c', trigger: { kind: 'reminder_due', reminderId: 'r9' } })],
      context,
      new Set(),
    )
    expect(proposed).toEqual([
      { ruleId: 'a', action: 'notify', message: 'Bill is due', idempotencyKey: 'a:reminder_due:r1' },
    ])
  })

  it('repeated runs propose nothing twice (idempotent)', () => {
    const first = dryRun([rule({ id: 'a' })], context, new Set())
    const second = dryRun([rule({ id: 'a' })], context, new Set(first.map((p) => p.idempotencyKey)))
    expect(second).toEqual([])
  })

  it('a recurring reminder fires again on its next occurrence', () => {
    const september = { ...context, occurrences: { r1: '2026-09-01T08:00:00Z' } }
    const october = { ...context, occurrences: { r1: '2026-10-01T08:00:00Z' } }
    const first = dryRun([rule({ id: 'a' })], september, new Set())
    expect(first[0]!.idempotencyKey).toBe('a:reminder_due:r1@2026-09-01T08:00:00Z')
    const seen = new Set(first.map((p) => p.idempotencyKey))
    // Same occurrence stays idempotent; the next one is proposed once more.
    expect(dryRun([rule({ id: 'a' })], september, seen)).toEqual([])
    expect(dryRun([rule({ id: 'a' })], october, seen)).toHaveLength(1)
  })

  it('fires spend triggers against flagged transactions', () => {
    const proposed = dryRun(
      [rule({ id: 's', trigger: { kind: 'spend_flagged', transactionId: 't1' }, action: 'suggest_review', message: 'Review this' })],
      { dueReminderIds: [], flaggedTransactionIds: ['t1'] },
      new Set(),
    )
    expect(proposed[0]!.idempotencyKey).toBe('s:spend_flagged:t1')
  })

  it('detects conflicting rules and ignores disabled ones', () => {
    expect(
      findConflicts([
        rule({ id: 'a' }),
        rule({ id: 'b' }),
        rule({ id: 'c', action: 'suggest_review' }),
        rule({ id: 'd', enabled: false }),
      ]),
    ).toEqual([['a', 'b']])
    expect(findConflicts([rule({ id: 'a' })])).toEqual([])
  })

  it('enable/disable are explicit transitions', () => {
    expect(disableRule(rule({ id: 'a' })).enabled).toBe(false)
    expect(enableRule(rule({ id: 'a', enabled: false })).enabled).toBe(true)
  })

  it('audit trail is append-only and frozen', () => {
    const trail = logRun([], { ruleId: 'a', at: '2026-09-01T00:00:00Z', idempotencyKey: 'a:reminder_due:r1', proposed: 1, appliedByCaller: false })
    expect(trail).toHaveLength(1)
    expect(Object.isFrozen(trail)).toBe(true)
    const longer = logRun(trail, { ruleId: 'a', at: '2026-09-02T00:00:00Z', idempotencyKey: 'a:reminder_due:r1', proposed: 0, appliedByCaller: false })
    expect(longer).toHaveLength(2)
    expect(trail).toHaveLength(1)
  })
})

describe('automation boundary', () => {
  it('contains no unattended, remote, or write primitive', () => {
    const source = readFileSync(join(process.cwd(), 'src/features/automation/automationRules.ts'), 'utf8')
    expect(source).not.toMatch(/\b(setInterval|setTimeout|requestAnimationFrame|queueMicrotask)\s*\(/)
    expect(source).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket)\s*\(/)
    expect(source).not.toMatch(/\.(insert|update|delete|upsert|rpc)\s*\(/)
    expect(source).not.toMatch(/transfer|payment|pay\b/i)
  })
})
