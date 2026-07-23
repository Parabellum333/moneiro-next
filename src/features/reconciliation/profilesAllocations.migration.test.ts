import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the 3C.5c migration (statement_import_profiles +
 * confirm_statement_allocations): verifies the security-critical shape without a
 * database — RLS, membership-scoped writers, viewer read-only, no DELETE grant,
 * SECURITY INVOKER RPC with a fixed search_path, no DEFINER, no anon/public
 * execute, and the recon guard/audit reuse.
 */
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations')

function sql(): string {
  const file = readdirSync(migrationsDir).find((f) => f.endsWith('_statement_import_profiles_and_allocations.sql'))
  if (!file) throw new Error('3C.5c migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8').replace(/--[^\n]*/g, '').toLowerCase()
}
const s = sql()

describe('3C.5c migration — profiles security shape', () => {
  it('enables RLS on statement_import_profiles', () => {
    expect(s).toContain('alter table public.statement_import_profiles enable row level security')
  })

  it('scopes writes to owner/admin/member (viewers are read-only)', () => {
    expect(s).toContain('create policy statement_import_profiles_select')
    expect(s).toContain('create policy statement_import_profiles_insert')
    expect(s).toContain('create policy statement_import_profiles_update')
    // No delete policy and no delete grant → no physical deletes.
    expect(s).not.toContain('for delete')
    expect(s).toContain('grant select, insert, update on table public.statement_import_profiles to authenticated')
    expect(s).toMatch(/m\.role in \('owner', 'admin', 'member'\)/)
  })

  it('has an UPDATE policy with both USING and WITH CHECK', () => {
    const update = s.slice(s.indexOf('create policy statement_import_profiles_update'))
    expect(update).toContain('using (')
    expect(update).toContain('with check (')
  })

  it('never grants profiles to anon', () => {
    expect(s).toContain('revoke all on table public.statement_import_profiles from anon, authenticated')
  })

  it('keeps the household immutable and stamps updated_at', () => {
    expect(s).toContain('forbid_household_change')
    expect(s).toContain('set_updated_at')
  })

  it('constrains the profile to CSV and caps the JSON size (no data leakage)', () => {
    expect(s).toContain("check (format = 'csv')")
    expect(s).toContain('pg_column_size(column_mapping) <= 4096')
    expect(s).toContain("jsonb_typeof(column_mapping) = 'object'")
  })

  it('keeps the account in the same household (composite FK)', () => {
    expect(s).toContain('statement_import_profiles_account_same_household')
    expect(s).toContain('references public.accounts (id, household_id)')
  })
})

describe('3C.5c migration — confirm_statement_allocations shape', () => {
  it('is SECURITY INVOKER with a fixed empty search_path (never DEFINER)', () => {
    const fn = s.slice(s.indexOf('function public.confirm_statement_allocations'))
    expect(fn).toContain('security invoker')
    expect(fn).toContain("set search_path = ''")
    expect(s).not.toContain('security definer')
  })

  it('is executable only by authenticated (revoked from public/anon)', () => {
    expect(s).toContain('revoke all on function public.confirm_statement_allocations(uuid, jsonb, uuid) from public, anon')
    expect(s).toContain('grant execute on function public.confirm_statement_allocations(uuid, jsonb, uuid) to authenticated')
  })

  it('validates membership, currency, sign and both aggregates before writing', () => {
    const fn = s.slice(s.indexOf('function public.confirm_statement_allocations'))
    expect(fn).toContain('not a writable member of this household')
    expect(fn).toContain('currency mismatch')
    expect(fn).toContain('incompatible sign between the line and a transaction')
    expect(fn).toContain('the total allocation exceeds the statement line amount')
    expect(fn).toContain('the allocation exceeds a transaction effect on this account')
  })

  it('blocks changes to a completed reconciliation and reconciled transactions', () => {
    const fn = s.slice(s.indexOf('function public.confirm_statement_allocations'))
    expect(fn).toContain('reopen the reconciliation before changing these allocations')
    expect(fn).toContain('a selected transaction is already reconciled on this account')
  })

  it('archives superseded matches (never deletes) and audits through the helper', () => {
    const fn = s.slice(s.indexOf('function public.confirm_statement_allocations'))
    expect(fn).toContain("set status = 'archived'")
    expect(fn).not.toContain('delete from public.statement_transaction_matches')
    expect(fn).toContain('record_reconciliation_audit')
    expect(fn).toContain("set_config('app.recon_ctx', 'on', true)")
  })

  it('locks the line and each transaction for update (concurrency-safe)', () => {
    const fn = s.slice(s.indexOf('function public.confirm_statement_allocations'))
    expect(fn).toContain('from public.bank_statement_lines where id = p_line_id for update')
    expect(fn).toContain('from public.transactions where id = v_txn and household_id = v_line.household_id for update')
  })
})
