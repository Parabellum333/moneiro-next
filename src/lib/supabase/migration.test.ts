import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the profiles migration. Verifies the security-critical shape
 * of the RLS policies and grants without needing a running database, so the
 * migration cannot be silently weakened. (Full behavioural isolation — user A
 * vs user B — is covered by supabase/tests/profiles_rls.test.sql via
 * `supabase test db`.)
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function profilesMigration(): string {
  const file = readdirSync(migrationsDir).find((f) =>
    f.endsWith('_create_profiles.sql'),
  )
  if (!file) throw new Error('profiles migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8').toLowerCase()
}

describe('profiles migration', () => {
  const sql = profilesMigration()

  it('enables RLS on the table', () => {
    expect(sql).toContain('alter table public.profiles enable row level security')
  })

  it('scopes every policy to the authenticated role with a non-null uid', () => {
    expect(sql).toMatch(/for select[\s\S]*to authenticated/)
    expect(sql).toMatch(/for insert[\s\S]*to authenticated/)
    expect(sql).toMatch(/for update[\s\S]*to authenticated/)
    expect(sql).toContain('auth.uid() is not null')
    // Owner is always the caller.
    expect(sql).toContain('id = auth.uid()')
  })

  it('gives UPDATE both USING and WITH CHECK', () => {
    const update = sql.slice(sql.indexOf('profiles_update_own'))
    expect(update).toContain('using (')
    expect(update).toContain('with check (')
  })

  it('does not grant DELETE and does not use SECURITY DEFINER', () => {
    expect(sql).not.toContain('security definer')
    expect(sql).not.toMatch(/grant[^;]*delete/)
  })

  it('revokes access from anon', () => {
    expect(sql).toContain('revoke all on table public.profiles from anon')
  })
})
