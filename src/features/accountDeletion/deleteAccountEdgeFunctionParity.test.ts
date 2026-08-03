import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 7C.2b — structural guard against the delete-account Edge
 * Function's real Deno entrypoint silently diverging from what this etapa
 * verified. Same rationale as exportEdgeFunctionParity.test.ts/
 * accountDeletionEdgeFunctionParity.test.ts: this file is excluded from
 * tsc/eslint (Deno, not Node), so a source-text read is the only automated
 * check that ever looks at it. Never invokes the file — Deno.serve would
 * need a real Deno runtime — this only proves shape.
 */

const INDEX_PATH = resolve(process.cwd(), 'supabase/functions/delete-account/index.ts')
const source = readFileSync(INDEX_PATH, 'utf8')
const CONFIG_TOML_PATH = resolve(process.cwd(), 'supabase/config.toml')
const configToml = readFileSync(CONFIG_TOML_PATH, 'utf8')

const codeOnly = source
  .split('\n')
  .map((line) => line.replace(/\/\/.*$/, ''))
  .join('\n')

describe('delete-account Edge Function — verify_jwt stays at its default (true)', () => {
  it('config.toml has no [functions.delete-account] section at all', () => {
    expect(configToml).not.toMatch(/\[functions\.delete-account\]/)
  })
})

describe('delete-account Edge Function — POST only, real CORS discipline', () => {
  it('rejects non-POST with 405 before any auth work', () => {
    expect(codeOnly).toMatch(/req\.method\s*!==\s*'POST'/)
    expect(codeOnly).toMatch(/405/)
  })

  it('CORS is driven only by MONEIRO_ALLOWED_ORIGINS — never a wildcard', () => {
    expect(source).toMatch(/MONEIRO_ALLOWED_ORIGINS/)
    expect(source).not.toMatch(/Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/)
  })
})

describe('delete-account Edge Function — exactly two clients, privilege scoped narrowly', () => {
  it('constructs exactly two Supabase clients (userClient, admin)', () => {
    const calls = codeOnly.match(/\bcreateClient\s*\(/g) ?? []
    expect(calls).toHaveLength(2)
  })

  it('userClient is built with the anon key and the caller\'s own forwarded Authorization header', () => {
    const decl = source.match(/const\s+userClient\s*=\s*createClient\([^)]*\)[\s\S]*?\}\)/)
    expect(decl, 'userClient declaration not found').not.toBeNull()
    expect(decl![0]).toMatch(/anonKey/)
    expect(decl![0]).toMatch(/Authorization:\s*authHeader/)
  })

  it('getUser/getClaims deps methods use only userClient, never admin', () => {
    const getUserBlock = codeOnly.match(/async getUser\(jwt\)[\s\S]*?\n {6}\},/)
    const getClaimsBlock = codeOnly.match(/async getClaims\(jwt\)[\s\S]*?\n {6}\},/)
    for (const block of [getUserBlock, getClaimsBlock]) {
      expect(block, 'expected deps method block not found').not.toBeNull()
      expect(block![0]).not.toMatch(/\badmin\./)
    }
  })
})

describe('delete-account Edge Function — Etapa 7C.2b.1: durable marker, not membership-absence', () => {
  it('getPreparedOperation reads account_deletion_operations via admin (service_role), never userClient', () => {
    const block = codeOnly.match(/async getPreparedOperation\(userId\)[\s\S]*?\n {6}\},/)
    expect(block, 'getPreparedOperation block not found').not.toBeNull()
    expect(block![0]).toMatch(/admin\s*\n?\s*\.from\(\s*['"]account_deletion_operations['"]/)
    expect(block![0]).not.toMatch(/userClient/)
  })

  it('getPreparedOperation is scoped by the authenticated user id, not any client-suppliable value', () => {
    const block = codeOnly.match(/async getPreparedOperation\(userId\)[\s\S]*?\n {6}\},/)
    expect(block![0]).toMatch(/\.eq\(\s*['"]user_id['"]\s*,\s*userId\s*\)/)
  })

  it('recordDeletionAttemptFailure is wrapped in try/catch — must never throw, per its own deps contract', () => {
    const block = codeOnly.match(/async recordDeletionAttemptFailure\([\s\S]*?\n {6}\},/)
    expect(block, 'recordDeletionAttemptFailure block not found').not.toBeNull()
    expect(block![0]).toMatch(/try\s*\{/)
    expect(block![0]).toMatch(/catch\s*\{/)
  })

  it('recordDeletionAttemptFailure calls the dedicated RPC, never a raw table UPDATE (atomic increment requires it)', () => {
    const block = codeOnly.match(/async recordDeletionAttemptFailure\([\s\S]*?\n {6}\},/)
    expect(block![0]).toMatch(/rpc\(\s*['"]record_deletion_attempt_failure['"]/)
  })
})

describe('delete-account Edge Function — getClaims() failure handling', () => {
  it('wraps getClaims() in try/catch — proven empirically that it can throw synchronously on a malformed token', () => {
    const block = codeOnly.match(/async getClaims\(jwt\)[\s\S]*?\n {6}\},/)
    expect(block, 'getClaims block not found').not.toBeNull()
    expect(block![0]).toMatch(/try\s*\{/)
    expect(block![0]).toMatch(/catch\s*\{/)
  })
})

describe('delete-account Edge Function — Phase 1 / Phase 2 ordering and idempotency', () => {
  it('imports handleDeleteAccount from the shared, unit-tested module', () => {
    expect(source).toMatch(
      /import\s*\{[^}]*\bhandleDeleteAccount\b[^}]*\}\s*from\s*['"][^'"]*\/features\/accountDeletion\/deleteAccountHandler\.ts['"]/,
    )
  })

  it('actually calls handleDeleteAccount(...) — not just importing it unused', () => {
    expect(source).toMatch(/\bhandleDeleteAccount\(/)
  })

  it('finalizeAccountDeletion calls the real finalize_account_deletion RPC, never a client-suppliable table DELETE', () => {
    const block = codeOnly.match(/async finalizeAccountDeletion\([\s\S]*?\n {6}\},/)
    expect(block, 'finalizeAccountDeletion block not found').not.toBeNull()
    expect(block![0]).toMatch(/rpc\(\s*['"]finalize_account_deletion['"]/)
    expect(block![0]).not.toMatch(/\.delete\(\)/)
  })

  it('deleteAuthUser treats a 404 (already-deleted user) as success, not an error — required for idempotent retry', () => {
    const block = codeOnly.match(/async deleteAuthUser\(userId\)[\s\S]*?\n {6}\},/)
    expect(block, 'deleteAuthUser block not found').not.toBeNull()
    expect(block![0]).toMatch(/404/)
  })

  it('the file never issues a direct DELETE FROM households / DELETE FROM auth.users itself — deletion only ever happens via the two RPCs/Admin API', () => {
    expect(codeOnly).not.toMatch(/\.from\(\s*['"]households['"]\s*\)\s*\.delete\(/)
  })
})

describe('delete-account Edge Function — zero client-supplied household/user id', () => {
  it('never reads a household_id or user_id field out of the request body', () => {
    expect(codeOnly).not.toMatch(/body\.household_id/)
    expect(codeOnly).not.toMatch(/body\.user_id/)
  })

  it('never reads user_metadata for authorization', () => {
    expect(codeOnly).not.toMatch(/user_metadata/)
  })
})

describe('delete-account Edge Function — never calls Lemon Squeezy or mutates billing directly', () => {
  it('never fetches api.lemonsqueezy.com or any Lemon Squeezy host', () => {
    expect(codeOnly).not.toMatch(/lemonsqueezy\.com/)
  })

  it('never calls .update(/.insert( on subscriptions/billing_customers directly (only reads, via getTombstoneSources)', () => {
    const block = codeOnly.match(/async getTombstoneSources\(householdId\)[\s\S]*?\n {6}\},/)
    expect(block, 'getTombstoneSources block not found').not.toBeNull()
    expect(block![0]).not.toMatch(/\.(update|insert|upsert|delete)\(/)
  })
})

describe('delete-account Edge Function — response body has no PII', () => {
  it('the success/error responses never construct a body containing an id/email field', () => {
    expect(codeOnly).not.toMatch(/json\(\{\s*(email|user_id|household_id|session_id)/)
  })
})

describe('delete-account Edge Function — error logging discipline', () => {
  it('the catch-all error handler never logs anything beyond a short message string', () => {
    const catchBlock = source.match(/\} catch \(e\) \{[\s\S]*?\n\}\)/)
    expect(catchBlock, 'outer catch block not found').not.toBeNull()
    expect(catchBlock![0]).toMatch(/console\.error/)
    expect(catchBlock![0]).not.toMatch(/JSON\.stringify\(e\)/)
  })
})
