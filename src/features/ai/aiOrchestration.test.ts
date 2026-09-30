import { describe, expect, it } from 'vitest'
import {
  isolateFailures,
  planOrchestration,
  type OrchestrationInput,
} from './aiOrchestration'

/** Gate 57 — ordered plans, consent gating, failure isolation. */
const base: OrchestrationInput = {
  adapterId: 'local',
  surfaces: ['documents', 'tax_context'],
  consent: { documents: true, tax_context: true },
  packId: 'pack-1',
  documentIds: ['doc-1', 'doc-2'],
}

describe('ai orchestration', () => {
  it('orders manual ingest before local explanation with provenance', () => {
    const plan = planOrchestration(base)
    expect(plan.adapterId).toBe('local')
    expect(plan.degraded).toBe(false)
    expect(plan.steps.map((s) => `${s.surface}:${s.kind}`)).toEqual([
      'documents:manual_ingest',
      'documents:local_explain',
      'tax_context:review_gate',
      'tax_context:local_explain',
    ])
    for (const s of plan.steps) {
      expect(s.status).toBe('ready')
      expect(s.sourceIds.length).toBeGreaterThan(0)
      expect(s.requiresConsent).toBe(true)
    }
    expect(plan.steps[0]!.sourceIds).toEqual(['doc-1', 'doc-2'])
    expect(plan.steps[2]!.sourceIds).toEqual(['pack-1'])
  })

  it('blocks steps without consent, with reasons', () => {
    const plan = planOrchestration({
      ...base,
      consent: { documents: false, tax_context: true },
    })
    expect(plan.steps[0]!.status).toBe('blocked')
    expect(plan.steps[0]!.reason).toBe('documents consent not granted')
    expect(plan.steps[1]!.status).toBe('blocked')
    expect(plan.steps[2]!.status).toBe('ready')
  })

  it('blocks tax steps without a selected pack', () => {
    const plan = planOrchestration({ ...base, packId: null })
    expect(plan.steps[2]!.status).toBe('blocked')
    expect(plan.steps[2]!.reason).toBe('no pack selected')
    expect(plan.steps[2]!.sourceIds).toEqual([])
    expect(plan.steps[0]!.status).toBe('ready')
  })

  it('drops unknown surfaces instead of guessing', () => {
    const plan = planOrchestration({
      ...base,
      surfaces: ['documents', 'ocr_live' as never],
    })
    expect(plan.steps.map((s) => s.surface)).toEqual(['documents', 'documents'])
  })

  it('isolates a failed step without taking the plan down', () => {
    const plan = planOrchestration(base)
    const degraded = isolateFailures(plan, { 'documents:1': 'source unreadable' })
    expect(degraded.degraded).toBe(true)
    expect(degraded.steps[1]!.status).toBe('degraded')
    expect(degraded.steps[1]!.reason).toBe('source unreadable')
    expect(degraded.steps[0]!.status).toBe('ready')
    expect(degraded.steps[2]!.status).toBe('ready')
    expect(Object.isFrozen(degraded)).toBe(true)
  })

  it('ignores failure reports for steps that are not ready', () => {
    const blocked = planOrchestration({
      ...base,
      consent: { documents: false, tax_context: true },
    })
    const out = isolateFailures(blocked, { 'documents:0': 'late failure' })
    expect(out.degraded).toBe(false)
    expect(out.steps[0]!.status).toBe('blocked')
    expect(out.steps[0]!.reason).toBe('documents consent not granted')
  })
})
