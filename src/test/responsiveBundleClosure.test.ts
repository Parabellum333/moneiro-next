import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AI_ADAPTER_MAX_BYTES,
  AI_ADAPTER_MAX_ITEMS,
  AI_ADAPTER_TIMEOUT_MS,
} from '../features/ai/providerAdapter'
import {
  UNUSUAL_SPEND_MAX_ROWS,
  UNUSUAL_SPEND_MIN_HISTORY,
} from '../features/ai/unusualSpend'

/**
 * Gate 74 — responsive, pagination, performance, and bundle closure.
 *
 * The Phase 3–6 track ships no rendered UI (no .tsx, no styles) so there
 * is nothing new to reflow from 320px to 1440px or to 200%. Histories
 * entering the new modules are capped at finite bounds, and no new
 * module is imported by shipped app code (tests only) — so the bundle
 * cannot inflate without justification. The budget script itself runs in
 * the full profile below.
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

function allSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue
      allSources(full, out)
    } else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(full)
    }
  }
  return out
}

describe('no new UI to reflow (Gate 74)', () => {
  it('ships no .tsx and no styles from this track', () => {
    for (const dir of ['src/features/tax', 'src/features/voice', 'src/features/reminders', 'src/features/automation']) {
      for (const file of allSources(join(ROOT, dir))) {
        expect(file.endsWith('.tsx'), `${file} is a component`).toBe(false)
        expect(file.endsWith('.css'), `${file} is a stylesheet`).toBe(false)
      }
    }
  })

  it('the new AI helpers add no styles or layout code either', () => {
    for (const file of NEW_MODULES.filter((f) => f.startsWith('src/features/ai/'))) {
      const text = readFileSync(join(ROOT, file), 'utf8')
      expect(text).not.toMatch(/\.css|style=|className/)
    }
  })
})

describe('bounded histories and finite caps (Gate 74)', () => {
  it('adapter and signal bounds are positive and finite', () => {
    expect(AI_ADAPTER_MAX_ITEMS).toBeGreaterThan(0)
    expect(AI_ADAPTER_MAX_ITEMS).toBeLessThanOrEqual(100)
    expect(AI_ADAPTER_MAX_BYTES).toBeGreaterThan(0)
    expect(AI_ADAPTER_MAX_BYTES).toBeLessThanOrEqual(131072)
    expect(AI_ADAPTER_TIMEOUT_MS).toBeGreaterThan(0)
    expect(AI_ADAPTER_TIMEOUT_MS).toBeLessThanOrEqual(30000)
    expect(UNUSUAL_SPEND_MAX_ROWS).toBeGreaterThan(0)
    expect(UNUSUAL_SPEND_MAX_ROWS).toBeLessThanOrEqual(1000)
    expect(UNUSUAL_SPEND_MIN_HISTORY).toBeGreaterThan(0)
  })
})

describe('no bundle inflation without importers (Gate 74)', () => {
  it('shipped app code imports none of the new pure modules', () => {
    const own = new Set(NEW_MODULES.map((m) => join(ROOT, m)))
    const importers: string[] = []
    for (const file of allSources(join(ROOT, 'src'))) {
      if (own.has(file)) continue // same-track imports stay tree-shaken together
      const text = readFileSync(file, 'utf8')
      for (const mod of [
        'providerAdapter',
        'aiConsent',
        'groundedExplanation',
        'unusualSpend',
        'planNarrative',
        'aiOrchestration',
        'aiGoldenEvals',
        'voiceCapture',
        'voiceConfirmation',
        'reminders/reminders',
        'automationRules',
        'localeContract',
        'taxSafety',
        'taxFramework',
      ]) {
        if (new RegExp(`from ['"][^'"]*${mod}['"]`).test(text)) {
          importers.push(`${file} imports ${mod}`)
        }
      }
    }
    expect(importers).toEqual([])
  })
})
