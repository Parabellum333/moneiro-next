import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 6 — static, structural proof that the local, hand-written
 * `BackLink` duplicates were actually removed, not just visually replaced.
 * Matches only a local component/function DEFINITION named exactly
 * `BackLink` (`function BackLink(`) — importing or using the shared
 * `@/components/ui` primitive (`import { BackLink }`, `<BackLink ...>`) is
 * expected and always allowed; this test would never flag those.
 *
 * Gate 6b extends this file (rather than adding parallel infrastructure) with
 * the equivalent proof for `CtaLink`, the second confirmed duplicate found by
 * the Gate 6-R audit.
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

function collectSrcFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const abs = join(dir, entry.name)
    if (entry.isDirectory()) {
      collectSrcFiles(abs, out)
    } else if (['.ts', '.tsx'].includes(extname(entry.name)) && !entry.name.match(/\.test\.tsx?$/)) {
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
    // Gate 10-b split `DebtContractPage` into a container and a pure view, and
    // the back link went with the pixels. The invariant is unchanged — that
    // site uses the shared primitive and defines nothing of its own — so this
    // points at the file that renders it now rather than at the file that used
    // to. The "defined exactly once" check above is what actually guards the
    // consolidation, and it sees every file in `src/`.
    const knownFiles = [
      'features/money/AccountDetailPage.tsx',
      'features/planning/components/DebtContractView.tsx',
      'features/planning/components/GoalDetailPage.tsx',
    ]
    for (const rel of knownFiles) {
      const content = readFileSync(join(SRC_ROOT, rel), 'utf8')
      expect(content, `${rel} should import BackLink from @/components/ui`).toMatch(/import\s*{[^}]*\bBackLink\b[^}]*}\s*from\s*'@\/components\/ui'/)
      expect(content, `${rel} should no longer define its own local BackLink`).not.toMatch(/function BackLink\s*\(/)
    }
  })
})

describe('CtaLink elimination (Gate 6b)', () => {
  it('src/features/public/CtaLink.tsx no longer exists', () => {
    expect(existsSync(join(SRC_ROOT, 'features/public/CtaLink.tsx'))).toBe(false)
  })

  it('no file defines a CtaLink component anywhere in src/', () => {
    const files = collectTsxFiles(SRC_ROOT)
    const definitions = files.filter((f) => {
      const content = readFileSync(f, 'utf8')
      return /\bfunction CtaLink\s*\(/.test(content) || /\bconst CtaLink\s*[:=]/.test(content)
    })
    expect(definitions, `CtaLink must not be defined anywhere — found in: ${definitions.join(', ')}`).toEqual([])
  })

  it('no file imports or references CtaLink anywhere in src/', () => {
    const files = collectSrcFiles(SRC_ROOT)
    const references = files.filter((f) => readFileSync(f, 'utf8').includes('CtaLink'))
    const relative = references.map((f) => f.slice(SRC_ROOT.length + 1).split('\\').join('/'))
    expect(
      relative,
      `CtaLink must not be referenced anywhere except LinkButton's own doc comment — found in: ${relative.join(', ')}`,
    ).toEqual(['components/ui/LinkButton.tsx'])
  })

  it('the three former CtaLink consumers now import LinkButton from @/components/ui and use it', () => {
    const knownFiles = ['features/public/HomePage.tsx', 'features/public/PricingPage.tsx', 'features/public/PublicLayout.tsx']
    for (const rel of knownFiles) {
      const content = readFileSync(join(SRC_ROOT, rel), 'utf8')
      expect(content, `${rel} should import LinkButton from @/components/ui`).toMatch(
        /import\s*{[^}]*\bLinkButton\b[^}]*}\s*from\s*'@\/components\/ui'/,
      )
      expect(content, `${rel} should render at least one <LinkButton`).toMatch(/<LinkButton\b/)
    }
  })

  it('legitimate plain text-links (react-router-dom Link/NavLink) remain unrestricted in the former consumers', () => {
    // Proves the migration did not impose a blanket "no <Link>" rule — PricingPage's
    // /refund text-link and PublicLayout's nav/footer/sign-in Links are intentionally untouched.
    const pricing = readFileSync(join(SRC_ROOT, 'features/public/PricingPage.tsx'), 'utf8')
    expect(pricing).toMatch(/<Link\s+to="\/refund"/)

    const layout = readFileSync(join(SRC_ROOT, 'features/public/PublicLayout.tsx'), 'utf8')
    expect(layout).toMatch(/<NavLink\b/)
    expect(layout).toMatch(/<Link\s+to="\/auth\/sign-in"/)
  })
})
