import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 6 — static, structural proof that the local, hand-written
 * `BackLink` duplicates were actually removed, not just visually replaced.
 * Matches only a local component/function DEFINITION named exactly
 * `BackLink` (`function BackLink(`) — importing or using the shared
 * `@/components/ui` primitive (`import { BackLink }`, `<BackLink ...>`) is
 * expected and always allowed; this test would never flag those.
 */

const SRC_ROOT = join(import.meta.dirname, '..')

function collectTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const abs = join(dir, entry.name)
    if (entry.isDirectory()) {
      collectTsxFiles(abs, out)
    } else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) {
      out.push(abs)
    }
  }
  return out
}

describe('BackLink consolidation (Gate 6)', () => {
  it('defines the BackLink component exactly once, in src/components/ui/BackLink.tsx', () => {
    const files = collectTsxFiles(SRC_ROOT)
    const definitions = files.filter((f) => {
      const content = readFileSync(f, 'utf8')
      return /\bfunction BackLink\s*\(/.test(content) || /\bconst BackLink\s*[:=]/.test(content)
    })
    const relative = definitions.map((f) => f.slice(SRC_ROOT.length + 1).split('\\').join('/'))
    expect(relative, `BackLink must be defined exactly once (the shared primitive) — found in: ${relative.join(', ')}`).toEqual([
      'components/ui/BackLink.tsx',
    ])
  })

  it('the three originally-known duplicates now import the shared primitive instead of defining their own', () => {
    const knownFiles = [
      'features/money/AccountDetailPage.tsx',
      'features/planning/components/DebtContractPage.tsx',
      'features/planning/components/GoalDetailPage.tsx',
    ]
    for (const rel of knownFiles) {
      const content = readFileSync(join(SRC_ROOT, rel), 'utf8')
      expect(content, `${rel} should import BackLink from @/components/ui`).toMatch(/import\s*{[^}]*\bBackLink\b[^}]*}\s*from\s*'@\/components\/ui'/)
      expect(content, `${rel} should no longer define its own local BackLink`).not.toMatch(/function BackLink\s*\(/)
    }
  })
})
