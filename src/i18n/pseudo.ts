/**
 * Etapa 5A.2 — dev/test-only pseudo-locales.
 *
 * Two synthetic languages, generated at runtime from the canonical EN bundles
 * (never copied by hand, so they can never drift):
 *
 *   qps — pseudo LTR: accented, ~35% longer. Catches truncation, clipping and
 *         layouts that only fit English.
 *   qpr — pseudo RTL: the same transform, marked right-to-left. Catches layout
 *         that assumes left-to-right (its `dir` comes from the locale registry).
 *
 * `qps`/`qpr` are private-use ISO-639 subtags (the `qaa`–`qtz` range), so they
 * can never collide with a real language. Pseudo-RTL is NOT Arabic or Hebrew:
 * it is a direction + expansion probe, and no incomplete translation is enabled
 * by it.
 *
 * What the transform must never break: interpolation placeholders, nesting,
 * markup, plural keys, URLs, numbers, amounts, currency codes and other
 * technical tokens — all are passed through untouched (see PROTECTED).
 */

export const PSEUDO_LTR = 'qps'
export const PSEUDO_RTL = 'qpr'
export const PSEUDO_LANGUAGES = [PSEUDO_LTR, PSEUDO_RTL] as const
export type PseudoLanguage = (typeof PSEUDO_LANGUAGES)[number]

/** Pseudo-locales exist only in development and in the Playwright build; a real
 *  production bundle neither ships nor accepts them. */
export const pseudoEnabled: boolean =
  import.meta.env.DEV || import.meta.env.VITE_E2E === 'true'

export function isPseudoLanguage(tag: string | null | undefined): tag is PseudoLanguage {
  return tag === PSEUDO_LTR || tag === PSEUDO_RTL
}

/** Target growth. 0.35 sits in the middle of the required 30–40% band. */
const EXPANSION = 0.35
const PAD = '·'
const MARKERS: Record<PseudoLanguage, readonly [string, string]> = {
  [PSEUDO_LTR]: ['⟦', '⟧'],
  // U+200F RIGHT-TO-LEFT MARK gives the string itself a strong RTL context, so
  // even an isolated label renders right-to-left.
  [PSEUDO_RTL]: ['‏⟪', '⟫‏'],
}

// Latin letters → visually equivalent accented forms. Strictly 1:1 on single
// code points, so lengths (and therefore the expansion budget) stay predictable.
const ACCENTS: Record<string, string> = {
  a: 'ȧ', b: 'ƀ', c: 'ċ', d: 'ḑ', e: 'ḗ', f: 'ƒ', g: 'ġ', h: 'ħ', i: 'ī',
  j: 'ĵ', k: 'ķ', l: 'ĺ', m: 'ḿ', n: 'ń', o: 'ō', p: 'ƥ', q: 'ɋ', r: 'ř',
  s: 'ş', t: 'ŧ', u: 'ŭ', v: 'ṽ', w: 'ẇ', x: 'ẋ', y: 'ȳ', z: 'ż',
  A: 'Ȧ', B: 'Ɓ', C: 'Ċ', D: 'Ḑ', E: 'Ḗ', F: 'Ƒ', G: 'Ġ', H: 'Ħ', I: 'Ī',
  J: 'Ĵ', K: 'Ķ', L: 'Ĺ', M: 'Ḿ', N: 'Ń', O: 'Ō', P: 'Ƥ', Q: 'Ɋ', R: 'Ř',
  S: 'Ş', T: 'Ŧ', U: 'Ŭ', V: 'Ṽ', W: 'Ẇ', X: 'Ẋ', Y: 'Ȳ', Z: 'Ż',
}

/**
 * Runs that must survive verbatim, in priority order:
 *   {{value}} / {{count, number}}  interpolation
 *   $t(ns:key)                     nesting
 *   <b> … </0>                     markup
 *   https://… www.…                URLs
 *   anything containing a digit    amounts, dates, percentages, SHA-256, 12 MB
 *   2+ upper-case letters          RON, IBAN, CSV, OFX, APR, MDL, OCR
 */
const PROTECTED =
  /(\{\{[^}]*\}\}|\$t\([^)]*\)|<[^<>]+>|https?:\/\/\S+|\bwww\.\S+|[A-Za-z]*\d[\w.,:%/-]*|\b[A-Z][A-Z0-9]+\b)/g

function accent(text: string): string {
  let out = ''
  for (const ch of text) out += ACCENTS[ch] ?? ch
  return out
}

/**
 * Pseudo-localizes one string: accents the translatable letters, pads it to
 * ~35% more width and wraps it in markers so truncation and accidental string
 * concatenation are obvious on screen.
 */
export function pseudoText(text: string, tag: PseudoLanguage): string {
  if (!text) return text
  const [open, close] = MARKERS[tag]
  // Split on protected runs; String.split keeps the capture groups, so odd
  // indices are the protected runs and even indices are translatable text.
  const parts = text.split(PROTECTED)
  const body = parts.map((part, i) => (i % 2 === 1 ? part : accent(part))).join('')
  // The two markers and the separating space are already part of the budget, so
  // the padding only makes up the remainder. Very short labels inevitably grow
  // by more than 35% — which is exactly where truncation hurts most.
  const padding = PAD.repeat(Math.max(0, Math.round(text.length * EXPANSION) - 3))
  const suffix = padding ? ` ${padding}` : ''
  return `${open}${body}${suffix}${close}`
}

/** Recursively pseudo-localizes a namespace bundle (values only — keys, and
 *  therefore i18next's plural suffixes, are never touched). */
export function pseudoBundle<T>(bundle: T, tag: PseudoLanguage): T {
  if (typeof bundle === 'string') return pseudoText(bundle, tag) as T
  if (Array.isArray(bundle)) return bundle.map((v) => pseudoBundle(v, tag)) as T
  if (bundle && typeof bundle === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(bundle as Record<string, unknown>)) {
      out[k] = pseudoBundle(v, tag)
    }
    return out as T
  }
  return bundle
}
