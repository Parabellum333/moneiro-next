import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/20260824140550_planning_lifecycle_consistency.sql'),
  'utf8',
).toLowerCase()

describe('Gate 24 planning lifecycle migration', () => {
  it('stores exact pre-archive statuses for goals and recurring rules', () => {
    expect(sql).toContain('add column archived_from_status text')
    expect(sql).toContain("archived_from_status in ('active', 'paused', 'completed')")
    expect(sql).toContain("archived_from_status in ('active', 'suspended')")
  })

  it.each([
    'archive_savings_goal', 'restore_savings_goal',
    'archive_recurring_rule', 'restore_recurring_rule',
    'archive_budget_period', 'restore_budget_period',
    'archive_goal_reserve_event', 'restore_goal_reserve_event',
    'archive_savings_interest', 'restore_savings_interest',
    'archive_statement_import_profile', 'restore_statement_import_profile',
  ])('defines the checked %s RPC', (name) => {
    expect(sql).toContain(`function public.${name}(`)
  })

  it('keeps every public lifecycle wrapper SECURITY INVOKER', () => {
    const wrappers = sql.match(/returns void language (?:plpgsql|sql) security invoker/g) ?? []
    expect(wrappers.length).toBeGreaterThanOrEqual(12)
  })

  it('closes direct lifecycle writes and archived-parent edits', () => {
    expect(sql).toContain('planning archive state must change through its lifecycle function')
    expect(sql).toContain('an archived planning row is read-only until restored')
    expect(sql).toContain('import profile archive state must change through its lifecycle function')
    expect(sql).toContain('an archived budget period is read-only until restored')
  })

  it('refuses restore dependencies and identity conflicts explicitly', () => {
    expect(sql).toContain('restore the goal account first')
    expect(sql).toContain('restore the recurring rule accounts first')
    expect(sql).toContain('an active budget already exists for this month')
    expect(sql).toContain('an active import profile already uses this name')
  })

  it('checks virtual-reserve and interest-leg invariants before flipping flags', () => {
    expect(sql).toContain('the lifecycle change would make the goal reserve negative')
    expect(sql).toContain('the lifecycle change would exceed the account balance')
    expect(sql).toContain('interest transaction legs are not in one restorable lifecycle state')
  })

  it('makes archived reserve and interest history reachable without changing RPC signatures', () => {
    expect(sql).toContain("pg_get_functiondef(\n    'public.list_goal_reserve_events_page")
    expect(sql).toContain("execute replace(v_goal_definition, e'    and not e.is_archived\\n', '')")
  })
})
