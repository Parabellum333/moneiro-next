import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProfileRow } from '@/lib/supabase/database.types'

/**
 * Premium 1.0 Gate 2 — service-layer contract for `ensureProfile`/
 * `updateProfile`: exactly what gets sent to Supabase, exactly what's
 * returned, and how a Supabase-reported error propagates. No network call —
 * the client is a fully chainable mock mirroring the real query shape each
 * function actually calls (`.upsert()`, `.select().eq().single()`,
 * `.update().eq().select().single()`).
 */

const state = vi.hoisted(() => ({
  upsertCalls: [] as { table: string; payload: unknown; options: unknown }[],
  selectCalls: [] as { table: string; column: string; id: string }[],
  updateCalls: [] as { table: string; payload: unknown; id: string }[],
  upsertError: null as unknown,
  selectResult: { data: null as unknown, error: null as unknown },
  updateResult: { data: null as unknown, error: null as unknown },
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    from: (table: string) => ({
      upsert: (payload: unknown, options: unknown) => {
        state.upsertCalls.push({ table, payload, options })
        return Promise.resolve({ error: state.upsertError })
      },
      select: (_columns: string) => ({
        eq: (column: string, id: string) => ({
          single: () => {
            state.selectCalls.push({ table, column, id })
            return Promise.resolve(state.selectResult)
          },
        }),
      }),
      update: (payload: unknown) => ({
        eq: (_column: string, id: string) => ({
          select: (_columns: string) => ({
            single: () => {
              state.updateCalls.push({ table, payload, id })
              return Promise.resolve(state.updateResult)
            },
          }),
        }),
      }),
    }),
  }),
}))

import { ensureProfile, updateProfile } from './profileService'

function row(overrides: Partial<ProfileRow> = {}): ProfileRow {
  return {
    id: 'user-1',
    display_name: null,
    country_code: null,
    fiscal_residence_country_code: null,
    locale: null,
    base_currency: null,
    timezone: null,
    simple_mode: false,
    onboarding_completed: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

beforeEach(() => {
  state.upsertCalls = []
  state.selectCalls = []
  state.updateCalls = []
  state.upsertError = null
  state.selectResult = { data: row(), error: null }
  state.updateResult = { data: row(), error: null }
})

describe('ensureProfile — read (idempotent create-if-absent, then select)', () => {
  it('idempotently upserts the exact caller id, then reads the row back by that same id', async () => {
    state.selectResult = { data: row({ id: 'user-42', display_name: 'Ana' }), error: null }
    const result = await ensureProfile('user-42')

    expect(state.upsertCalls).toHaveLength(1)
    expect(state.upsertCalls[0]!.table).toBe('profiles')
    expect(state.upsertCalls[0]!.payload).toEqual({ id: 'user-42' })
    expect(state.upsertCalls[0]!.options).toEqual({ onConflict: 'id', ignoreDuplicates: true })

    expect(state.selectCalls).toHaveLength(1)
    expect(state.selectCalls[0]!.id).toBe('user-42')
    expect(result).toEqual(row({ id: 'user-42', display_name: 'Ana' }))
  })

  it('never reads any id other than the exact one given — zero access to another user\'s profile', async () => {
    await ensureProfile('caller-only')
    expect(state.selectCalls[0]!.id).toBe('caller-only')
    expect(state.upsertCalls[0]!.payload).toEqual({ id: 'caller-only' })
  })

  it('propagates an upsert error and never attempts the select afterwards', async () => {
    state.upsertError = { message: 'permission denied', code: '42501' }
    await expect(ensureProfile('user-1')).rejects.toEqual({ message: 'permission denied', code: '42501' })
    expect(state.selectCalls).toHaveLength(0)
  })

  it('propagates a select error (e.g. the row is genuinely unreadable after upsert)', async () => {
    state.selectResult = { data: null, error: { message: 'no rows', code: 'PGRST116' } }
    await expect(ensureProfile('user-1')).rejects.toEqual({ message: 'no rows', code: 'PGRST116' })
  })
})

describe('updateProfile — write (partial patch, scoped to the caller)', () => {
  it('sends exactly the given patch — the service never adds or infers extra fields', async () => {
    await updateProfile('user-1', { display_name: 'Ana', simple_mode: false })
    expect(state.updateCalls).toHaveLength(1)
    expect(state.updateCalls[0]!.payload).toEqual({ display_name: 'Ana', simple_mode: false })
  })

  it('a minimal single-field patch is sent as-is (no other columns implied)', async () => {
    await updateProfile('user-1', { timezone: 'Europe/Chisinau' })
    expect(state.updateCalls[0]!.payload).toEqual({ timezone: 'Europe/Chisinau' })
  })

  it('preserves an explicit falsy boolean (simple_mode: false) rather than dropping it from the payload', async () => {
    await updateProfile('user-1', { simple_mode: false })
    expect(state.updateCalls[0]!.payload).toHaveProperty('simple_mode', false)
  })

  it('an onboarding_completed transition (false → true) is sent verbatim', async () => {
    await updateProfile('user-1', { onboarding_completed: true })
    expect(state.updateCalls[0]!.payload).toEqual({ onboarding_completed: true })
  })

  it('scopes the update to exactly the given user id, never a different one', async () => {
    await updateProfile('user-only-this-one', { locale: 'ro-RO' })
    expect(state.updateCalls[0]!.id).toBe('user-only-this-one')
  })

  it('returns the updated row from the database response', async () => {
    state.updateResult = { data: row({ display_name: 'Updated' }), error: null }
    const result = await updateProfile('user-1', { display_name: 'Updated' })
    expect(result.display_name).toBe('Updated')
  })

  it('propagates a Supabase update error (e.g. the row was deleted concurrently)', async () => {
    state.updateResult = { data: null, error: { message: 'row not found', code: 'PGRST116' } }
    await expect(updateProfile('user-1', { display_name: 'X' })).rejects.toEqual({ message: 'row not found', code: 'PGRST116' })
  })
})

describe('profile row shape — every existing column passes through untouched, exact types preserved (Gate 2 §B)', () => {
  it('a fully-populated row round-trips every real schema field with its exact type/value', async () => {
    const full = row({
      display_name: 'Ana Popescu',
      country_code: 'RO',
      fiscal_residence_country_code: 'RO',
      locale: 'ro-RO',
      base_currency: 'RON',
      timezone: 'Europe/Bucharest',
      simple_mode: true,
      onboarding_completed: true,
    })
    state.selectResult = { data: full, error: null }
    const result = await ensureProfile('user-1')
    expect(result).toEqual(full)
    expect(typeof result.simple_mode).toBe('boolean')
    expect(typeof result.onboarding_completed).toBe('boolean')
    expect(typeof result.created_at).toBe('string')
    expect(typeof result.updated_at).toBe('string')
  })

  it('a brand-new row (nullable fields null, boolean columns at their DB default) is returned as-is', async () => {
    const fresh = row()
    state.selectResult = { data: fresh, error: null }
    const result = await ensureProfile('user-new')
    expect(result.display_name).toBeNull()
    expect(result.country_code).toBeNull()
    expect(result.fiscal_residence_country_code).toBeNull()
    expect(result.locale).toBeNull()
    expect(result.base_currency).toBeNull()
    expect(result.timezone).toBeNull()
    expect(result.simple_mode).toBe(false)
    expect(result.onboarding_completed).toBe(false)
  })

  it('a realistic legacy row (region set before Gate 1 introduced timezone) round-trips with timezone still null', async () => {
    const legacy = row({ locale: 'ro', base_currency: 'RON', country_code: 'RO', timezone: null, onboarding_completed: true })
    state.selectResult = { data: legacy, error: null }
    const result = await ensureProfile('user-legacy')
    expect(result.timezone).toBeNull()
    expect(result.onboarding_completed).toBe(true)
    expect(result.base_currency).toBe('RON')
  })
})
