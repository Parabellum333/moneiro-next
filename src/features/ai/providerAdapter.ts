/**
 * Gate 52 — provider-neutral adapter contract.
 *
 * Replaceable interface only: no provider is selected, no SDK exists, no
 * secret is read, no network call is made. The default `local` adapter
 * serves the deterministic insight engine; any future remote adapter must
 * implement this interface and stays disabled until a funded owner gate.
 * Bounded context: source IDs, item cap, byte cap, and a fixed timeout.
 */

export const AI_ADAPTER_TIMEOUT_MS = 8_000
export const AI_ADAPTER_MAX_ITEMS = 25
export const AI_ADAPTER_MAX_BYTES = 32_768

export type AiAdapterId = 'local'

export interface AiContextItem {
  sourceId: string
  kind: 'fact' | 'uncertainty' | 'label'
  text: string
}

export interface AiBoundedContext {
  adapterId: AiAdapterId
  sourceIds: readonly string[]
  items: readonly AiContextItem[]
  truncated: boolean
  timeoutMs: number
}

export interface AiProviderAdapter {
  readonly id: AiAdapterId
  readonly timeoutMs: number
  readonly maxItems: number
  readonly maxBytes: number
  buildContext(sourceIds: readonly string[], items: readonly AiContextItem[]): AiBoundedContext
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

function boundItems(
  items: readonly AiContextItem[],
  maxItems: number,
  maxBytes: number,
): { kept: AiContextItem[]; truncated: boolean } {
  const kept: AiContextItem[] = []
  let bytes = 0
  for (const item of items) {
    if (kept.length >= maxItems) return { kept, truncated: true }
    const size = byteLength(item.sourceId) + byteLength(item.text) + 16
    if (bytes + size > maxBytes) return { kept, truncated: true }
    kept.push(item)
    bytes += size
  }
  return { kept, truncated: false }
}

export const localAdapter: AiProviderAdapter = {
  id: 'local',
  timeoutMs: AI_ADAPTER_TIMEOUT_MS,
  maxItems: AI_ADAPTER_MAX_ITEMS,
  maxBytes: AI_ADAPTER_MAX_BYTES,
  buildContext(sourceIds, items) {
    const { kept, truncated } = boundItems(items, AI_ADAPTER_MAX_ITEMS, AI_ADAPTER_MAX_BYTES)
    return {
      adapterId: 'local',
      sourceIds: [...new Set(sourceIds)],
      items: kept,
      truncated,
      timeoutMs: AI_ADAPTER_TIMEOUT_MS,
    }
  },
}

const registry: Record<AiAdapterId, AiProviderAdapter> = {
  local: localAdapter,
}

/** Unknown IDs fail closed to the local adapter — never to a network call. */
export function resolveAdapter(id: string): AiProviderAdapter {
  return (registry as Record<string, AiProviderAdapter>)[id] ?? localAdapter
}

export function registeredAdapterIds(): readonly AiAdapterId[] {
  return Object.keys(registry) as AiAdapterId[]
}
