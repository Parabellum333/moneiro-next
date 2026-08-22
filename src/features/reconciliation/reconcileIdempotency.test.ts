import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 9b-c-a — the idempotency contract, read off the versioned
 * migration rather than assumed.
 *
 * These are STATIC assertions about SQL that already exists. They demonstrate
 * that the server is safe against a repeated call; they do NOT demonstrate real
 * PostgreSQL concurrency, which needs an executable database. That limitation
 * is stated in the gate report rather than papered over.
 *
 * Nothing in Gate 9b-c changes any of this SQL — a second test below proves the
 * migration file is untouched in shape by checking the guarantees are all still
 * present.
 */

const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations')

const ENGINE = readFileSync(join(MIGRATIONS, '20260723180535_reconciliation_engine.sql'), 'utf8')
/** The allocations RPC lives in its own, later migration. */
const ALLOCATIONS = readFileSync(
  join(MIGRATIONS, '20260723194658_statement_import_profiles_and_allocations.sql'),
  'utf8',
)

/** The body of one plpgsql function, from its header to the next `$$;`. */
function functionBody(name: string, source = ENGINE): string {
  const start = source.indexOf(`function public.${name}(`)
  expect(start, `${name} is missing from its migration`).toBeGreaterThan(-1)
  const end = source.indexOf('$$;', start)
  return source.slice(start, end === -1 ? undefined : end)
}

describe('confirm_statement_match is safe to call twice', () => {
  const body = functionBody('confirm_statement_match')

  it('takes a row lock before deciding anything', () => {
    expect(body).toContain('for update')
  })

  it('returns early when the match is already confirmed', () => {
    expect(body).toMatch(/if v_m\.status = 'confirmed' then\s+return;/)
  })

  it('still validates the account, the currency and the sign', () => {
    expect(body).toContain('the transaction does not affect this account')
    expect(body).toContain('currency mismatch')
    expect(body).toContain('incompatible sign')
  })

  it('caps the confirmed allocation at the line amount', () => {
    expect(body).toContain('the confirmed allocation exceeds the statement line amount')
  })
})

describe('complete_account_reconciliation is safe to call twice', () => {
  const body = functionBody('complete_account_reconciliation')

  it('takes a row lock before deciding anything', () => {
    expect(body).toContain('for update')
  })

  it('returns early when the reconciliation is already completed', () => {
    expect(body).toMatch(/if v_r\.status = 'completed' then\s+return;/)
  })

  it('refuses anything that is not a draft or reopened row', () => {
    expect(body).toContain('only a draft can be completed')
  })

  it('recomputes the balance in the DATABASE and refuses a non-zero difference', () => {
    expect(body).toContain('the reconciliation does not balance')
  })

  it('refuses while statement rows are still unresolved', () => {
    expect(body).toContain('some statement lines are still unresolved')
  })
})

describe('reopen_account_reconciliation is guarded', () => {
  const body = functionBody('reopen_account_reconciliation')

  it('takes a row lock', () => {
    expect(body).toContain('for update')
  })

  it('only reopens a completed reconciliation', () => {
    expect(body).toContain('only a completed reconciliation can be reopened')
  })

  it('refuses when a later completed reconciliation exists', () => {
    expect(body).toContain('reopen the later reconciliation first')
  })

  it('releases the lock by archiving the items rather than deleting them', () => {
    expect(body).toContain('set is_archived = true')
  })
})

describe('a repeated create is deduplicated by the database', () => {
  it('account_reconciliations carries a UNIQUE client_request_id', () => {
    expect(ENGINE).toContain('account_reconciliations_client_request_uk unique (client_request_id)')
  })

  it('the allocation RPC takes a client request id too', () => {
    expect(functionBody('confirm_statement_allocations', ALLOCATIONS)).toContain('p_client_request_id')
  })
})

describe('the client generates a NEW request id per create call', () => {
  it('is honest about what that means for a retry', () => {
    const service = readFileSync(
      join(process.cwd(), 'src', 'features', 'reconciliation', 'reconciliationService.ts'),
      'utf8',
    )
    // `createReconciliation` mints `crypto.randomUUID()` on every call, so a
    // retry after a network failure is a NEW request as far as the unique index
    // is concerned. That is a real limitation, recorded here so it is not
    // mistaken for end-to-end idempotency, and it is unchanged by this gate.
    expect(service).toContain("p_client_request_id: crypto.randomUUID()")
  })
})

describe('Gate 9b-c changes none of this SQL', () => {
  it('adds no migration of its own', () => {
    const migrations = readdirSync(MIGRATIONS)
      .filter((name) => name.endsWith('.sql'))
      .sort()
    // The reconciliation engine is still the latest word on these functions;
    // no 9b-c migration exists.
    expect(migrations.some((name) => name.toLowerCase().includes('9b'))).toBe(false)
    expect(migrations.some((name) => name.toLowerCase().includes('reconcile_ui'))).toBe(false)
  })

  it('the client still calls exactly the existing RPC names', () => {
    const service = readFileSync(
      join(process.cwd(), 'src', 'features', 'reconciliation', 'reconciliationService.ts'),
      'utf8',
    )
    const called = [...service.matchAll(/\.rpc\('([a-z_]+)'/g)].map((match) => match[1]).sort()
    expect(called).toEqual([
      'complete_account_reconciliation',
      'confirm_statement_allocations',
      'confirm_statement_match',
      'create_account_reconciliation',
      'create_reconciliation_adjustment',
      'create_transaction_from_statement_line',
      // Gate 11-b — F-9b-2 closed; these two replaced direct table writes.
      'ignore_statement_line',
      'reopen_account_reconciliation',
      'restore_statement_line',
      'unconfirm_statement_match',
    ])
  })
})
