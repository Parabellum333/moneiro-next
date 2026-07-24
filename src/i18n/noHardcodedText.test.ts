import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 5A — a guard against hardcoded, user-visible text in production UI. It
 * flags multi-word string literals in accessibility/user-facing attributes
 * (aria-label / placeholder / title / alt) and capitalized multi-word JSX text
 * nodes that do NOT go through i18n. Dev harnesses, tests and stories are
 * excluded (they never ship in the production dist). The allowlist is empty and
 * MUST stay justified — a growing allowlist means untranslated UI.
 */

const ROOTS = ['src/features', 'src/components', 'src/app', 'src/pages']
const A11Y_ATTR = /\b(?:aria-label|placeholder|title|alt)\s*=\s*"([^"{}]*\s[^"{}]*)"/g
// A capitalized multi-word phrase placed directly between JSX tags (not `{t(...)}`).
const JSX_TEXT = />\s*([A-Z][a-z]+(?:\s+[A-Za-z',.!?-]+){1,})\s*</g

// Justified, non-UI exceptions (brand, technical, format tokens). Keep minimal.
const ALLOW = [
  /^Moneiro/,
  /^[A-Z]{3}$/, // ISO codes
  /aria-label="[^"]*(?:%s|\{\{)/, // interpolation tokens
]

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const name of entries) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name === 'dev' || name === '__mocks__') continue
      walk(p, out)
    } else if (p.endsWith('.tsx') && !p.endsWith('.test.tsx') && !/Harness|\.stories\./.test(p)) {
      out.push(p)
    }
  }
  return out
}

function findHardcoded(file: string): string[] {
  const src = readFileSync(file, 'utf8')
  const hits: string[] = []
  for (const re of [A11Y_ATTR, JSX_TEXT]) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(src))) {
      const text = m[1]!.trim()
      if (text.length < 4) continue
      if (ALLOW.some((a) => a.test(text) || a.test(m![0]))) continue
      hits.push(`${text} — ${file}`)
    }
  }
  return hits
}

describe('no hardcoded user-visible text', () => {
  it('has no untranslated a11y attributes or JSX text in production components', () => {
    const files = ROOTS.flatMap((r) => walk(r))
    expect(files.length).toBeGreaterThan(50) // sanity: it actually scanned the app
    const violations = files.flatMap(findHardcoded)
    expect(violations, `hardcoded UI text found:\n${violations.join('\n')}`).toEqual([])
  })
})
