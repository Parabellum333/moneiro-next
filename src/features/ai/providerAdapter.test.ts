import { describe, expect, it } from 'vitest'
import {
  AI_ADAPTER_MAX_BYTES,
  AI_ADAPTER_MAX_ITEMS,
  AI_ADAPTER_TIMEOUT_MS,
  localAdapter,
  registeredAdapterIds,
  resolveAdapter,
  type AiContextItem,
} from './providerAdapter'

/** Gate 52 — replaceable interface, bounded context, fail-closed resolve. */
describe('provider-neutral adapter', () => {
  it('registers exactly the local adapter', () => {
    expect(registeredAdapterIds()).toEqual(['local'])
    expect(localAdapter.id).toBe('local')
    expect(localAdapter.timeoutMs).toBe(AI_ADAPTER_TIMEOUT_MS)
    expect(localAdapter.maxItems).toBe(AI_ADAPTER_MAX_ITEMS)
    expect(localAdapter.maxBytes).toBe(AI_ADAPTER_MAX_BYTES)
  })

  it('unknown adapter IDs fail closed to local (no network)', () => {
    for (const id of ['openai', 'remote', '', 'LOCAL']) {
      expect(resolveAdapter(id)).toBe(localAdapter)
    }
  })

  it('bounds items and bytes, flags truncation', () => {
    const item = (i: number): AiContextItem => ({
      sourceId: `src-${i % 3}`,
      kind: 'fact',
      text: `fact ${i}`,
    })
    const full = localAdapter.buildContext(
      ['a', 'b', 'a'],
      Array.from({ length: AI_ADAPTER_MAX_ITEMS + 5 }, (_, i) => item(i)),
    )
    expect(full.adapterId).toBe('local')
    expect(full.sourceIds).toEqual(['a', 'b'])
    expect(full.items.length).toBe(AI_ADAPTER_MAX_ITEMS)
    expect(full.truncated).toBe(true)
    expect(full.timeoutMs).toBe(AI_ADAPTER_TIMEOUT_MS)

    const small = localAdapter.buildContext(['a'], [item(0), item(1)])
    expect(small.truncated).toBe(false)
    expect(small.items.length).toBe(2)
  })

  it('caps bytes even when the item count fits', () => {
    const big: AiContextItem = { sourceId: 'a', kind: 'fact', text: 'x'.repeat(AI_ADAPTER_MAX_BYTES) }
    const ctx = localAdapter.buildContext(['a'], [big])
    expect(ctx.truncated).toBe(true)
    expect(ctx.items.length).toBe(0)
  })

  it('keeps the timeout positive and bounded', () => {
    expect(AI_ADAPTER_TIMEOUT_MS).toBeGreaterThan(0)
    expect(AI_ADAPTER_TIMEOUT_MS).toBeLessThanOrEqual(30_000)
  })
})
