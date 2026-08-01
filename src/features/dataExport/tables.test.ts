import { describe, expect, it } from 'vitest'
import { buildSelect, EXPORT_TABLES } from './tables'

/**
 * Etapa 7C.1 — static checks on the export allowlist itself. This is the
 * ONE place a leaked provider id, a redundant household_id, or a
 * lossy-float money column would first show up, so it gets its own
 * dedicated, exhaustive guard rather than relying only on
 * exportHandler.test.ts's happy-path coverage.
 */

const FORBIDDEN_SUBSTRINGS = [
  'ls_customer_id', 'ls_subscription_id', 'ls_checkout_id', 'ls_variant_id',
  'checkout_url', 'variant_id', 'resource_type', 'resource_id',
  'signature', 'secret', 'service_role',
]

const ACTOR_REFERENCE_COLUMNS = [
  'created_by', 'imported_by', 'confirmed_by', 'completed_by', 'reopened_by',
  'actor', 'actor_id', 'requested_by',
]

describe('EXPORT_TABLES — allowlist safety', () => {
  it('every table name is unique and every filename is unique', () => {
    const tableNames = EXPORT_TABLES.map((t) => t.table)
    const filenames = EXPORT_TABLES.map((t) => t.filename)
    expect(new Set(tableNames).size).toBe(tableNames.length)
    expect(new Set(filenames).size).toBe(filenames.length)
  })

  it('no billing/Lemon Squeezy/system table is ever listed', () => {
    const billingTables = ['billing_customers', 'subscriptions', 'billing_checkout_intents', 'subscription_webhook_events']
    for (const t of billingTables) {
      expect(EXPORT_TABLES.map((s) => s.table)).not.toContain(t)
    }
  })

  it('household_id is never in any column allowlist (redundant with the manifest)', () => {
    for (const spec of EXPORT_TABLES) {
      expect(spec.columns).not.toContain('household_id')
    }
  })

  it('no actor/provenance column referencing auth.users is ever included', () => {
    for (const spec of EXPORT_TABLES) {
      for (const col of ACTOR_REFERENCE_COLUMNS) {
        expect(spec.columns, `${spec.table}.${col} should not be exported`).not.toContain(col)
      }
    }
  })

  it('no column name anywhere matches a known provider/secret/system pattern', () => {
    for (const spec of EXPORT_TABLES) {
      for (const col of spec.columns) {
        for (const forbidden of FORBIDDEN_SUBSTRINGS) {
          expect(col.toLowerCase(), `${spec.table}.${col} looks provider/secret-shaped`).not.toContain(forbidden)
        }
      }
    }
  })

  it('every moneyColumns entry is itself present in that table\'s columns list', () => {
    for (const spec of EXPORT_TABLES) {
      for (const money of spec.moneyColumns) {
        expect(spec.columns, `${spec.table}.${money} listed as money but not in columns`).toContain(money)
      }
    }
  })

  it('the profile table is scoped by "self", every other table by "household" or "rls-only"', () => {
    const profile = EXPORT_TABLES.find((t) => t.table === 'profiles')
    expect(profile?.scope).toBe('self')
    const others = EXPORT_TABLES.filter((t) => t.table !== 'profiles')
    for (const spec of others) {
      expect(['household', 'rls-only']).toContain(spec.scope)
    }
  })

  it('transaction_splits is the only rls-only table (it has no household_id column at all)', () => {
    const rlsOnly = EXPORT_TABLES.filter((t) => t.scope === 'rls-only')
    expect(rlsOnly.map((t) => t.table)).toEqual(['transaction_splits'])
  })
})

describe('buildSelect', () => {
  it('casts every moneyColumns entry to ::text and leaves other columns bare', () => {
    const spec = {
      table: 'x',
      filename: 'x.csv',
      scope: 'household' as const,
      columns: ['id', 'amount', 'name'],
      moneyColumns: ['amount'],
    }
    expect(buildSelect(spec)).toBe('id, amount::text, name')
  })

  it('produces a plain select list when a table has no money columns', () => {
    const spec = {
      table: 'x',
      filename: 'x.csv',
      scope: 'household' as const,
      columns: ['id', 'name'],
      moneyColumns: [],
    }
    expect(buildSelect(spec)).toBe('id, name')
  })

  it('every real table spec produces a select string containing every allowlisted column name', () => {
    for (const spec of EXPORT_TABLES) {
      const select = buildSelect(spec)
      for (const col of spec.columns) {
        expect(select).toContain(col)
      }
    }
  })
})
