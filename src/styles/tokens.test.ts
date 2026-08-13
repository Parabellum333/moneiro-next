import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 5 — static contract tests for the design token source of
 * truth. Plain text/regex assertions against the real CSS file (not a CSS
 * parser) — `import.meta.url` is unreliable for path resolution under
 * Vitest's jsdom environment (resolves against jsdom's stubbed browser
 * `location`, not a real `file:` URL — same issue documented in
 * src/test/a11y.ts), so `import.meta.dirname` is used instead.
 */
const tokensCss = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8')
const tailwindConfig = readFileSync(join(import.meta.dirname, '../../tailwind.config.ts'), 'utf8')

describe('design tokens — contract', () => {
  it('every required semantic color token is defined', () => {
    const required = [
      '--color-canvas',
      '--color-surface',
      '--color-surface-muted',
      '--color-border',
      '--color-ink',
      '--color-ink-muted',
      '--color-ink-subtle',
      '--color-primary',
      '--color-primary-hover',
      '--color-primary-soft',
      '--color-primary-contrast',
      '--color-positive',
      '--color-positive-soft',
      '--color-positive-contrast',
      '--color-warning',
      '--color-warning-soft',
      '--color-warning-contrast',
      '--color-danger',
      '--color-danger-soft',
      '--color-danger-contrast',
      '--color-focus',
    ]
    for (const token of required) {
      expect(tokensCss, `missing token: ${token}`).toMatch(new RegExp(`${token}:\\s*\\d`))
    }
  })

  // These check the ACTIVE declared value only (`--token: R G B;`) — the old,
  // WCAG-failing hex is deliberately still mentioned in each token's own
  // migration-history comment (documentation, not a live value), so a bare
  // "the old hex string never appears anywhere in the file" check would be
  // wrong: it would fail on the very comment explaining the fix.
  it('--color-ink-subtle is the Gate 4c value (#60708A / "96 112 138"), not reverted', () => {
    expect(tokensCss).toMatch(/--color-ink-subtle:\s*96\s+112\s+138/)
    expect(tokensCss).not.toMatch(/--color-ink-subtle:\s*104\s+122\s+150/)
  })

  it('--color-positive is the Gate 5 value (#0B7970 / "11 121 112"), not the old WCAG-failing one', () => {
    expect(tokensCss).toMatch(/--color-positive:\s*11\s+121\s+112/)
    expect(tokensCss).not.toMatch(/--color-positive:\s*13\s+148\s+136/)
  })

  it('--color-warning is the Gate 5 value (#996500 / "153 101 0"), not the old WCAG-failing one', () => {
    expect(tokensCss).toMatch(/--color-warning:\s*153\s+101\s+0/)
    expect(tokensCss).not.toMatch(/--color-warning:\s*180\s+118\s+0/)
  })

  it('defines exactly one :root block — no dark-mode / prefers-color-scheme token overrides', () => {
    expect(tokensCss).not.toMatch(/prefers-color-scheme/)
    expect(tokensCss).not.toMatch(/\[data-theme/)
    expect((tokensCss.match(/:root/g) ?? []).length).toBe(1)
  })

  it('declares light-only via color-scheme: light', () => {
    expect(tokensCss).toMatch(/color-scheme:\s*light/)
  })

  it('every CSS custom property has a matching Tailwind theme.colors entry (single source of truth)', () => {
    const cssVars = [...tokensCss.matchAll(/--color-([a-z-]+):/g)].map((m) => m[1])
    for (const name of cssVars) {
      if (name === 'focus') {
        expect(tailwindConfig, 'missing Tailwind mapping for --color-focus').toMatch(/focus:\s*'rgb\(var\(--color-focus\)/)
        continue
      }
      const varRef = `var(--color-${name})`
      expect(tailwindConfig, `Tailwind config has no reference to --color-${name}`).toContain(varRef)
    }
  })
})
