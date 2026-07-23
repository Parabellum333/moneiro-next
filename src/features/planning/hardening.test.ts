import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the recurring-transitions hardening migration. Behavioural
 * coverage (retry returns the same transaction, paid vs skipped, next_due after
 * transitions, category blocks) is in supabase/tests and the live run.
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function hardeningSql(): string {
  const file = readdirSync(migrationsDir).find((f) =>
    f.endsWith('_harden_recurring_transitions.sql'),
  )
  if (!file) throw new Error('hardening migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const sql = hardeningSql()

describe('recurring transitions hardening', () => {
  it('adds a partial unique index on transaction_id (no double-pay)', () => {
    expect(sql).toContain('recurring_occurrences_txn_uk')
    expect(sql).toMatch(
      /on public\.recurring_occurrences \(transaction_id\)\s+where transaction_id is not null/,
    )
  })

  it('locks the occurrence and the rule with FOR UPDATE', () => {
    expect(sql).toMatch(
      /from public\.recurring_occurrences\s+where id = p_occurrence for update/,
    )
    expect(sql).toMatch(/from public\.recurring_rules\s+where id = v_occ\.rule_id for update/)
  })

  it('makes paid idempotent and refuses paying a skipped occurrence', () => {
    // Already-paid returns the existing transaction (no second insert).
    expect(sql).toContain('return v_occ.transaction_id')
    expect(sql).toContain('a skipped occurrence must be restored before it can be paid')
  })

  it('creates the transaction with source = recurring, without touching others', () => {
    expect(sql).toContain("'recurring'")
    expect(sql).toContain(
      "check (source in ('manual', 'import', 'receipt', 'recurring'))",
    )
  })

  it('allows a NULL next_due_date and refreshes it on transitions', () => {
    expect(sql).toContain('alter column next_due_date drop not null')
    expect(sql).toContain("status in ('planned', 'overdue')")
  })

  it('enforces category correctness via composite foreign keys', () => {
    expect(sql).toContain('categories_id_kind_uk')
    expect(sql).toContain('budget_allocations_category_is_expense')
    expect(sql).toContain('recurring_rules_category_kind_match')
    expect(sql).toContain("check (category_kind = 'expense')")
  })

  it('keeps functions SECURITY INVOKER with a fixed search_path, no DEFINER', () => {
    expect(sql).not.toContain('security definer')
    expect(sql).toContain('security invoker')
    expect(sql).toContain("set search_path = ''")
  })
})
