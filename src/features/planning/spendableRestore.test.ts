import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/** Static guard on the spendable-accounts + restore_occurrence migration. */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function sql(): string {
  const file = readdirSync(migrationsDir).find((f) =>
    f.endsWith('_spendable_accounts_and_restore.sql'),
  )
  if (!file) throw new Error('spendable/restore migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const text = sql()

describe('spendable accounts + restore migration', () => {
  it('adds a NOT NULL available_for_spending with an eligibility CHECK', () => {
    expect(text).toContain('add column available_for_spending boolean not null')
    expect(text).toContain('accounts_spendable_eligible')
    expect(text).toContain("type in ('cash', 'checking', 'savings', 'ewallet')")
  })

  it('normalizes ineligible types to false via a trigger', () => {
    expect(text).toContain('normalize_account_spendable')
  })

  it('exposes available_for_spending on the security_invoker view', () => {
    expect(text).toContain('security_invoker = on')
    expect(text).toContain('a.available_for_spending')
  })

  it('restore_occurrence only restores a skipped occurrence, safely', () => {
    expect(text).toContain('restore_occurrence')
    expect(text).toContain('only a skipped occurrence can be restored')
    // occurrence -> rule lock order, recalc under the rule lock.
    expect(text).toContain('where id = p_occurrence for update')
    expect(text).toContain('where id = v_rule for update')
    expect(text).toContain("status in ('planned', 'overdue')")
  })

  it('keeps functions SECURITY INVOKER, search_path fixed, no public/anon execute', () => {
    expect(text).not.toContain('security definer')
    expect(text).toContain('security invoker')
    expect(text).toContain("set search_path = ''")
    expect(text).not.toMatch(/grant execute[^;]*to (public|anon)/)
  })
})
