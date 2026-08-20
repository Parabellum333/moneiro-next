import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 9b-e-i — structural guard for the PostgREST boundary test.
 *
 * `supabase/tests/rpcWireContract.mjs` needs a live local stack, so it cannot
 * run in the ordinary unit suite. That makes it exactly the kind of test that
 * quietly rots: deleted, weakened, or left broken with nobody noticing, which is
 * how finding F-9b-e-h-1 survived three gates in the first place.
 *
 * These assertions run everywhere and cost nothing. They cannot prove the wire
 * is correct — only the real round trip can do that — but they can prove the
 * test that does still exists, still asserts strings, and still refuses to talk
 * to anything but loopback.
 */

const ROOT = process.cwd()
const WIRE = readFileSync(join(ROOT, 'supabase/tests/rpcWireContract.mjs'), 'utf8')

describe('the boundary test exists and is local-only', () => {
  it('refuses any host that is not loopback, before making a request', () => {
    expect(WIRE).toContain('REFUSED:')
    expect(WIRE).toContain("'127.0.0.1', 'localhost'")
    expect(WIRE).toContain('process.exit(2)')
  })

  it('uses the real client against the real HTTP boundary', () => {
    expect(WIRE).toContain("from '@supabase/supabase-js'")
    expect(WIRE).toContain('createClient(')
    expect(WIRE).toContain(".rpc('list_transactions_page'")
  })

  it('carries no remote credential', () => {
    expect(WIRE).not.toContain('SUPABASE_ACCESS_TOKEN')
    expect(WIRE).not.toContain('service_role')
    expect(WIRE).not.toMatch(/https:\/\/[a-z0-9]+\.supabase\.co/)
  })
})

describe('the boundary test still asserts the money contract', () => {
  it('requires a string, not a number', () => {
    expect(WIRE).toContain("typeof value === 'string'")
    expect(WIRE).toContain('is NOT a JS number')
    expect(WIRE).toContain('PostgREST serialised numeric as a JSON number')
  })

  it('asserts exact decimal content, not just the type', () => {
    // A `typeof` check alone would pass on "12.34" when the contract is
    // "12.3400" — the trailing scale is the part precision loss destroys.
    expect(WIRE).toContain("=== '12.3400'")
    expect(WIRE).toContain("=== '-45.6700'")
    expect(WIRE).toContain("=== '200.0000'")
  })

  it('covers all three previously defective RPCs', () => {
    expect(WIRE).toContain("rpc('list_transactions_page'")
    expect(WIRE).toContain("rpc('get_transactions_by_ids'")
    expect(WIRE).toContain("rpc('list_account_ledger_page'")
  })

  it('covers null, negative and high-precision values', () => {
    expect(WIRE).toContain('null stays null')
    expect(WIRE).toContain('negative preserved')
    expect(WIRE).toContain('99999999.9999')
    expect(WIRE).toContain('0.0001')
  })

  it('checks authorization as well as shape', () => {
    expect(WIRE).toContain('a member cannot read another household')
    expect(WIRE).toContain('anon is refused')
  })

  it('is re-runnable, so a second run is not blocked by the first', () => {
    expect(WIRE).toContain('async function teardown()')
    expect(WIRE).toContain('await teardown()')
  })

  it('exits non-zero when an assertion fails', () => {
    expect(WIRE).toContain('process.exit(1)')
  })
})
