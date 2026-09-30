import { LOCALES, resolveLocale } from './localeRegistry'

/**
 * Gate 63 — locale reconciliation contract (PC-05).
 *
 * Ambiguous requests get one documented answer each — no silent guessing,
 * no invented locales:
 * - Norwegian: `nn` (Nynorsk) maps to `nb` (Bokmål, the supported entry).
 * - Arabic: every region variant (`ar-SA`, `ar-EG`, …) maps to generic
 *   `ar` until region-specific dictionaries exist (owner choice deferred).
 * - Chinese: `zh-HK` maps to `zh-TW` (both traditional script); anything
 *   else unmapped (e.g. `yue`) stays null rather than picking wrongly.
 * - Spanish: `es-419` is its own entry with fallback `es-ES`.
 *
 * Fallback chains are computed from the registry and are cycle-safe.
 * Only `ro`/`en` are enabled — enabling a locale needs Gates 64+ proof.
 */

/** Agreed request → registry tag. Absence means "no mapping", not English. */
const AGREED_VARIANT_MAP: Readonly<Record<string, string>> = {
  nn: 'nb',
  'nn-no': 'nb',
  no: 'nb',
  'ar-sa': 'ar',
  'ar-eg': 'ar',
  'ar-ae': 'ar',
  'ar-ma': 'ar',
  'zh-hk': 'zh-TW',
}

export function agreedTagFor(requested: string | null | undefined): string | null {
  if (!requested) return null
  const lower = requested.toLowerCase()
  const agreed = AGREED_VARIANT_MAP[lower]
  if (agreed) return agreed
  // Documented prefix rules: any other Latin American Spanish region maps
  // to es-419 (Spain keeps es-ES); any other Arabic region maps to ar.
  if (lower.startsWith('es-') && lower !== 'es-es') return 'es-419'
  if (lower.startsWith('ar-')) return 'ar'
  return resolveLocale(lower)?.tag ?? null
}

/** Registry fallback chain for a tag, ending in English, cycle-safe. */
export function fallbackChain(tag: string): readonly string[] {
  const chain: string[] = []
  const seen = new Set<string>()
  let current = resolveLocale(tag)?.tag ?? null
  while (current !== null && !seen.has(current)) {
    seen.add(current)
    chain.push(current)
    const entry = LOCALES.find((l) => l.tag === current)
    const next = entry?.fallback ?? 'en'
    current = next === current ? null : next
  }
  if (!chain.includes('en')) chain.push('en')
  return chain
}

/** Tags the real selector may show: registry-enabled only. */
export function selectableTags(): readonly string[] {
  return LOCALES.filter((l) => l.enabled).map((l) => l.tag)
}
