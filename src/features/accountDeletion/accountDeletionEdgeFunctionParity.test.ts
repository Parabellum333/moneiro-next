import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 7C.2a — structural guard against the account-deletion-status Edge
 * Function's real Deno entrypoint silently diverging from what this etapa
 * verified. Same rationale as exportEdgeFunctionParity.test.ts: this file
 * is excluded from tsc/eslint (Deno, not Node — see eslint.config.js), so a
 * source-text read is the only automated check that ever looks at it.
 * Never invokes the file — Deno.serve would need a real Deno runtime — this
 * only proves shape.
 *
 * Unlike export-household (which was hardened DOWN to zero service_role),
 * this function legitimately needs exactly TWO Supabase clients — see the
 * file's own module doc comment for why RLS structurally cannot answer a
 * household's member count. The checks below verify that privilege split
 * stays exactly as narrow as designed, not that service_role is absent.
 */

const INDEX_PATH = resolve(process.cwd(), 'supabase/functions/account-deletion-status/index.ts')
const source = readFileSync(INDEX_PATH, 'utf8')
const CONFIG_TOML_PATH = resolve(process.cwd(), 'supabase/config.toml')
const configToml = readFileSync(CONFIG_TOML_PATH, 'utf8')

/** Strips `//`-to-end-of-line comments — same convention/rationale as exportEdgeFunctionParity.test.ts. */
const codeOnly = source
  .split('\n')
  .map((line) => line.replace(/\/\/.*$/, ''))
  .join('\n')

describe('account-deletion-status Edge Function — verify_jwt stays at its default (true)', () => {
  it('config.toml has no [functions.account-deletion-status] section at all', () => {
    expect(configToml).not.toMatch(/\[functions\.account-deletion-status\]/)
  })
})

describe('account-deletion-status Edge Function — exactly two clients, privilege scoped narrowly', () => {
  it('constructs exactly two Supabase clients (userClient, and a lazily-built admin)', () => {
    const calls = codeOnly.match(/\bcreateClient\s*\(/g) ?? []
    expect(calls).toHaveLength(2)
  })

  it('userClient is built with the anon key and the caller\'s own forwarded Authorization header', () => {
    const decl = source.match(/const\s+userClient\s*=\s*createClient\([^)]*\)[\s\S]*?\}\)/)
    expect(decl, 'userClient declaration not found').not.toBeNull()
    expect(decl![0]).toMatch(/anonKey/)
    expect(decl![0]).toMatch(/Authorization:\s*authHeader/)
  })

  it('SUPABASE_SERVICE_ROLE_KEY is read in exactly one place: inside getAdmin/getMemberCount, never for getUser/getOwnMembership/getEntitlements', () => {
    const occurrences = codeOnly.match(/SUPABASE_SERVICE_ROLE_KEY/g) ?? []
    expect(occurrences).toHaveLength(1)
    const getUserBlock = codeOnly.match(/async getUser\(jwt\)[\s\S]*?\n {6}\},/)
    const getOwnMembershipBlock = codeOnly.match(/async getOwnMembership\(userId\)[\s\S]*?\n {6}\},/)
    const getEntitlementsBlock = codeOnly.match(/async getEntitlements\(householdId\)[\s\S]*?\n {6}\},/)
    for (const block of [getUserBlock, getOwnMembershipBlock, getEntitlementsBlock]) {
      expect(block, 'expected deps method block not found').not.toBeNull()
      expect(block![0]).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY|getAdmin\(\)/)
    }
  })

  it('the admin client is used only inside getMemberCount, and only for a head/count query — never a row-content select', () => {
    const getMemberCountBlock = codeOnly.match(/async getMemberCount\(householdId\)[\s\S]*?\n {6}\},/)
    expect(getMemberCountBlock, 'getMemberCount block not found').not.toBeNull()
    const block = getMemberCountBlock![0]
    expect(block).toMatch(/getAdmin\(\)/)
    expect(block).toMatch(/count:\s*['"]exact['"]/)
    expect(block).toMatch(/head:\s*true/)
    // A head:true count query returns no row content at all — this is a
    // structural guard against ever widening this one call to select('*').
    expect(block).not.toMatch(/select\(\s*['"]\*['"]/)
  })
})

describe('account-deletion-status Edge Function — zero client-supplied household/user id', () => {
  it('never reads a request body at all (no req.json()/req.text()) — the only client input used is the Authorization header', () => {
    expect(codeOnly).not.toMatch(/req\.json\(\)/)
    expect(codeOnly).not.toMatch(/req\.text\(\)/)
  })

  it('never reads user_metadata for authorization', () => {
    expect(codeOnly).not.toMatch(/user_metadata/)
  })
})

describe('account-deletion-status Edge Function — read-only, zero mutation', () => {
  it('never calls insert/update/upsert/delete/rpc-that-mutates against any table', () => {
    expect(codeOnly).not.toMatch(/\.insert\(/)
    expect(codeOnly).not.toMatch(/\.update\(/)
    expect(codeOnly).not.toMatch(/\.upsert\(/)
    expect(codeOnly).not.toMatch(/\.delete\(/)
    expect(codeOnly).not.toMatch(/auth\.admin\.deleteUser/)
  })

  it('the only RPC called is the sanctioned entitlements read', () => {
    const rpcCalls = codeOnly.match(/\.rpc\(\s*['"]([^'"]+)['"]/g) ?? []
    expect(rpcCalls).toEqual([".rpc('get_household_entitlements'"])
  })
})

describe('account-deletion-status Edge Function — response body is opaque to this file', () => {
  it('the success response body is built entirely from the imported handler result, not from literal field names written here (so the response shape lives in one place: DeletionEligibilityBody)', () => {
    // The response-field-name/PII check itself lives in
    // deletionEligibilityHandler.test.ts, against the actual returned
    // objects — this file only proves index.ts never independently
    // constructs the success body (e.g. never writes its own `{ email:
    // ..., household_id: ... }` object), which would bypass that check.
    expect(codeOnly).toMatch(/const\s*\{\s*httpStatus:\s*_httpStatus,\s*\.\.\.body\s*\}\s*=\s*result/)
    expect(codeOnly).not.toMatch(/json\(\{\s*(email|user_id|household_id)/)
  })
})

describe('account-deletion-status Edge Function — imports and calls the shared handler', () => {
  it('imports handleDeletionEligibility from the shared, unit-tested module', () => {
    expect(source).toMatch(
      /import\s*\{[^}]*\bhandleDeletionEligibility\b[^}]*\}\s*from\s*['"][^'"]*\/features\/accountDeletion\/deletionEligibilityHandler\.ts['"]/,
    )
  })

  it('actually calls handleDeletionEligibility(...) — not just importing it unused', () => {
    expect(source).toMatch(/\bhandleDeletionEligibility\(/)
  })
})

describe('account-deletion-status Edge Function — response/CORS discipline', () => {
  it('CORS is driven only by MONEIRO_ALLOWED_ORIGINS — never a wildcard', () => {
    expect(source).toMatch(/MONEIRO_ALLOWED_ORIGINS/)
    expect(source).not.toMatch(/Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/)
  })

  it('the catch-all error handler never logs anything beyond a short message string', () => {
    const catchBlock = source.match(/\} catch \(e\) \{[\s\S]*?\n\}\)/)
    expect(catchBlock, 'outer catch block not found').not.toBeNull()
    expect(catchBlock![0]).toMatch(/console\.error/)
    expect(catchBlock![0]).not.toMatch(/JSON\.stringify\(e\)/)
  })
})
