import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the schedule-serialization migration: every function that
 * generates occurrences or changes their state must lock the rule with
 * FOR UPDATE before recalculating next_due_date, so concurrent operations on
 * different occurrences of the same rule cannot persist a stale value.
 * Behavioural coverage is in supabase/tests and the live verification run.
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function sql(): string {
  const file = readdirSync(migrationsDir).find((f) =>
    f.endsWith('_serialize_recurring_schedule_updates.sql'),
  )
  if (!file) throw new Error('serialization migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const text = sql()

describe('recurring schedule serialization', () => {
  it('generate_occurrences locks the rule before generating/recalculating', () => {
    expect(text).toContain('where id = p_rule for update')
  })

  it('mark_occurrence_paid locks the rule (occurrence → rule order)', () => {
    expect(text).toContain('where id = v_occ.rule_id for update')
  })

  it('mark_occurrence_skipped now also locks the rule before recalc', () => {
    expect(text).toContain('where id = v_rule for update')
  })

  it('every recalc computes MIN(due_date) over open occurrences', () => {
    const recalcs = text.match(/status in \('planned', 'overdue'\)/g) ?? []
    // One recalc per function: generate, paid, skipped.
    expect(recalcs.length).toBeGreaterThanOrEqual(3)
    expect(text).toContain('min(due_date)')
  })

  it('keeps functions SECURITY INVOKER with a fixed search_path, no DEFINER', () => {
    expect(text).not.toContain('security definer')
    expect(text).toContain('security invoker')
    expect(text).toContain("set search_path = ''")
    expect(text).not.toMatch(/grant execute[^;]*to (public|anon)/)
  })
})
