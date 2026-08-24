import { beforeEach, describe, expect, it, vi } from 'vitest'

const captured = vi.hoisted(() => ({
  clientCalls: 0,
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
  rpcs: [] as { name: string; args: Record<string, unknown> }[],
  nextError: null as unknown,
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => {
    captured.clientCalls += 1
    return {
      from: (table: string) => ({
        insert: (payload: Record<string, unknown>) => {
          captured.inserts.push({ table, payload })
          return Promise.resolve({ error: captured.nextError })
        },
      }),
      rpc: (name: string, args: Record<string, unknown>) => {
        captured.rpcs.push({ name, args })
        return Promise.resolve({ error: captured.nextError })
      },
    }
  },
}))

import {
  archiveCategory,
  createCategory,
  restoreCategory,
} from './categoriesService'

beforeEach(() => {
  captured.clientCalls = 0
  captured.inserts = []
  captured.rpcs = []
  captured.nextError = null
})

describe('createCategory', () => {
  it('inserts into categories with the trimmed name', async () => {
    await createCategory('h1', '  Coffee runs  ', 'expense')
    expect(captured.inserts).toHaveLength(1)
    expect(captured.inserts[0]!.table).toBe('categories')
    expect(captured.inserts[0]!.payload.name).toBe('Coffee runs')
  })

  it('collapses nothing else — inner spacing is the user’s own', async () => {
    await createCategory('h1', '\tSide  hustle\n', 'income')
    expect(captured.inserts[0]!.payload.name).toBe('Side  hustle')
  })

  it('always marks the category custom: is_default false and no key', async () => {
    await createCategory('h1', 'Pets', 'expense')
    const payload = captured.inserts[0]!.payload
    expect(payload.is_default).toBe(false)
    expect(payload).not.toHaveProperty('key')
  })

  it('sends the household and the kind unchanged', async () => {
    await createCategory('household-9', 'Bonus', 'income')
    expect(captured.inserts[0]!.payload).toEqual({
      household_id: 'household-9',
      name: 'Bonus',
      kind: 'income',
      is_default: false,
    })
  })

  it.each([
    ['an empty string', ''],
    ['only spaces', '   '],
    ['only whitespace characters', '\t\n  \r'],
  ])('rejects %s before touching the network', async (_label, name) => {
    await expect(createCategory('h1', name, 'expense')).rejects.toThrow(
      'category name is required',
    )
    expect(captured.clientCalls).toBe(0)
    expect(captured.inserts).toHaveLength(0)
  })

  it('rethrows the database error untouched so the caller can translate a 23505', async () => {
    const duplicate = {
      message: 'duplicate key value violates unique constraint',
      code: '23505',
    }
    captured.nextError = duplicate
    await expect(createCategory('h1', 'Groceries', 'expense')).rejects.toBe(
      duplicate,
    )
  })
})

describe('archiveCategory', () => {
  it('uses the checked soft-archive RPC', async () => {
    await archiveCategory('cat-7')
    expect(captured.rpcs).toEqual([
      { name: 'archive_category', args: { p_category_id: 'cat-7' } },
    ])
  })

  it('rethrows the database refusal for a system category', async () => {
    const refusal = {
      message: 'a system category cannot be renamed or archived',
      code: 'P0001',
    }
    captured.nextError = refusal
    await expect(archiveCategory('cat-system')).rejects.toBe(refusal)
    expect(captured.rpcs).toHaveLength(1)
  })
})

describe('restoreCategory', () => {
  it('uses the checked restore RPC and rethrows refusals untouched', async () => {
    await restoreCategory('cat-8')
    expect(captured.rpcs).toEqual([
      { name: 'restore_category', args: { p_category_id: 'cat-8' } },
    ])

    const refusal = {
      message: 'only an archived category can be restored',
      code: 'P0001',
    }
    captured.nextError = refusal
    await expect(restoreCategory('cat-8')).rejects.toBe(refusal)
  })
})
