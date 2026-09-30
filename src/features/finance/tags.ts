/**
 * Track C, CI-C2 — transaction tags and subcategory labels (pure helpers).
 */

export const MAX_TAGS_PER_TRANSACTION = 10
export const MAX_TAG_LENGTH = 30

/**
 * Normalizes free text into a stored tag: trimmed, lower case, inner spaces
 * become dashes, a leading "#" dropped, capped at 30 characters. Returns ''
 * when nothing usable remains.
 */
export function normalizeTag(input: string): string {
  return input
    .trim()
    .replace(/^#+/, '')
    .toLocaleLowerCase()
    .replace(/\s+/g, '-')
    .slice(0, MAX_TAG_LENGTH)
}

/** Adds a tag once, keeping order, respecting the per-transaction limit. */
export function addTag(tags: readonly string[], input: string): string[] {
  const tag = normalizeTag(input)
  if (tag === '' || tags.includes(tag) || tags.length >= MAX_TAGS_PER_TRANSACTION) return [...tags]
  return [...tags, tag]
}

/** What to insert and delete to go from `before` to `after`. */
export function tagDiff(before: readonly string[], after: readonly string[]): { add: string[]; remove: string[] } {
  const b = new Set(before)
  const a = new Set(after)
  return { add: [...a].filter((t) => !b.has(t)), remove: [...b].filter((t) => !a.has(t)) }
}

/** "Parent › Child" for a subcategory, or the plain label. */
export function categoryPathLabel<T extends { id: string; parent_id?: string | null }>(
  category: T,
  all: readonly T[],
  label: (c: T) => string,
): string {
  const parent = category.parent_id ? all.find((c) => c.id === category.parent_id) : undefined
  return parent ? `${label(parent)} › ${label(category)}` : label(category)
}

/**
 * Parents first, each followed by its children, preserving the given order
 * of parents (so usage ordering still applies) — for category pickers.
 */
export function groupByParent<T extends { id: string; parent_id?: string | null }>(categories: readonly T[]): T[] {
  const ids = new Set(categories.map((c) => c.id))
  const childrenOf = new Map<string, T[]>()
  const roots: T[] = []
  for (const c of categories) {
    if (c.parent_id && ids.has(c.parent_id)) {
      const list = childrenOf.get(c.parent_id) ?? []
      list.push(c)
      childrenOf.set(c.parent_id, list)
    } else {
      roots.push(c)
    }
  }
  return roots.flatMap((root) => [root, ...(childrenOf.get(root.id) ?? [])])
}
