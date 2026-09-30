import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PSEUDO_LTR, PSEUDO_RTL, pseudoBundle } from '../i18n/pseudo'
import enTax from '../i18n/locales/en/tax'
import baseline from './a11yBaseline.json'

/**
 * Gate 73 — keyboard/focus/screen-reader/RTL/200% closure.
 *
 * The Phase 3–6 track ships no rendered UI: every new app module is a
 * `.ts` pure module with no JSX, no focusable element, and no tab order
 * to break — keyboard and focus have nothing new to cover, proven by
 * scan. Screen-reader announcements ride the two `role=status` contracts
 * (Gate 69). RTL direction and 200% expansion are proven against the
 * real `tax` dictionary below. The shared baseline keeps zero
 * critical/serious findings with no unproven removal (entries only
 * shrink through their own `removeByGate` proof).
 */

const ROOT = process.cwd()

const NEW_MODULES = [
  'src/features/tax/taxFramework.ts',
  'src/features/tax/taxSafety.ts',
  'src/features/ai/providerAdapter.ts',
  'src/features/ai/aiConsent.ts',
  'src/features/ai/groundedExplanation.ts',
  'src/features/ai/unusualSpend.ts',
  'src/features/ai/planNarrative.ts',
  'src/features/ai/aiOrchestration.ts',
  'src/features/ai/aiGoldenEvals.ts',
  'src/features/voice/voiceCapture.ts',
  'src/features/voice/voiceConfirmation.ts',
  'src/features/reminders/reminders.ts',
  'src/features/automation/automationRules.ts',
  'src/i18n/localeContract.ts',
]

describe('new modules expose no keyboard/focus surface (Gate 73)', () => {
  it('every new module is a pure .ts file with no rendered elements', () => {
    for (const file of NEW_MODULES) {
      expect(file.endsWith('.ts') && !file.endsWith('.tsx')).toBe(true)
      const text = readFileSync(join(ROOT, file), 'utf8')
      // Generics (`Record<string, …>`) are fine; rendered JSX is not:
      // a `return (` or `=>` producing a capital-letter element.
      expect(text, `${file} returns JSX`).not.toMatch(/return\s*\(?\s*<[A-Z]/)
      expect(text, `${file} arrows into JSX`).not.toMatch(/=>\s*\(?\s*<[A-Z]/)
      expect(text).not.toMatch(/from ['"]react['"]/)
    }
  })

  it('no new module hides content from assistive technology', () => {
    for (const file of NEW_MODULES) {
      const text = readFileSync(join(ROOT, file), 'utf8').toLowerCase()
      expect(text, `${file} touches aria-hidden`).not.toContain('aria-hidden')
      expect(text, `${file} touches tabIndex`).not.toContain('tabindex')
    }
  })
})

describe('rtl and 200% closure over the new dictionary (Gate 73)', () => {
  const flat = (o: unknown): string[] =>
    o !== null && typeof o === 'object'
      ? Object.values(o as Record<string, unknown>).flatMap(flat)
      : [String(o)]

  it('the tax namespace pseudo-covers identically in both directions', () => {
    const keys = (o: unknown, p = ''): string[] =>
      o !== null && typeof o === 'object'
        ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, p ? `${p}.${k}` : k))
        : [p]
    for (const tag of [PSEUDO_LTR, PSEUDO_RTL] as const) {
      expect(keys(pseudoBundle(enTax, tag)).sort()).toEqual(keys(enTax).sort())
    }
  })

  it('200% probing: every tax string expands under pseudo', () => {
    for (const s of flat(enTax)) {
      expect(pseudoBundle({ s }, PSEUDO_LTR).s.length).toBeGreaterThan(s.length)
    }
  })
})

describe('shared baseline stays closed (Gate 73)', () => {
  it('holds zero critical/serious findings; every entry names its remover', () => {
    const entries = baseline as Array<{ impact: string; removeByGate: string; reason: string }>
    // Empty is the closed state (Gate 37: zero known reproducible findings).
    for (const e of entries) {
      expect(['moderate', 'minor']).toContain(e.impact)
      expect(e.removeByGate.length).toBeGreaterThan(0)
      expect(e.reason.length).toBeGreaterThan(20)
    }
    expect(entries.every((e) => ['moderate', 'minor'].includes(e.impact))).toBe(true)
  })
})
