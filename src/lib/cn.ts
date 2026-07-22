export type ClassValue =
  | string
  | number
  | null
  | false
  | undefined
  | ClassValue[]
  | Record<string, boolean | null | undefined>

/**
 * Minimal className combiner. Flattens arrays and objects and drops falsy
 * values. Kept dependency-free on purpose — we do not need Tailwind class
 * conflict resolution because component variants are authored to not overlap.
 */
export function cn(...inputs: ClassValue[]): string {
  const out: string[] = []

  const walk = (value: ClassValue): void => {
    if (!value) return
    if (typeof value === 'string' || typeof value === 'number') {
      out.push(String(value))
      return
    }
    if (Array.isArray(value)) {
      value.forEach(walk)
      return
    }
    for (const [key, enabled] of Object.entries(value)) {
      if (enabled) out.push(key)
    }
  }

  inputs.forEach(walk)
  return out.join(' ')
}
