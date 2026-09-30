import type { AiAdapterId } from './providerAdapter'

/**
 * Gate 57 — provider-neutral orchestration across documents and tax context.
 *
 * Pure plan assembly: the caller names wanted surfaces, consent states, and
 * stored review context; this module orders steps, attaches provenance, and
 * isolates failures. Ingestion is manual only (uploads the person already
 * made — no OCR, no provider, no interpretation). A step without consent is
 * blocked with a reason, never executed. A failed step degrades the plan
 * without taking the other steps down.
 */

export type OrchestratedSurface = 'documents' | 'tax_context'

export type OrchestrationStepKind = 'manual_ingest' | 'local_explain' | 'review_gate'

export interface OrchestrationStep {
  readonly kind: OrchestrationStepKind
  readonly surface: OrchestratedSurface
  readonly adapterId: AiAdapterId
  readonly sourceIds: readonly string[]
  readonly requiresConsent: boolean
  readonly consentGranted: boolean
  readonly status: 'ready' | 'blocked' | 'degraded'
  readonly reason: string | null
}

export interface OrchestrationPlan {
  readonly adapterId: AiAdapterId
  readonly steps: readonly OrchestrationStep[]
  readonly degraded: boolean
}

export interface OrchestrationInput {
  adapterId: AiAdapterId
  surfaces: readonly OrchestratedSurface[]
  consent: Readonly<Record<OrchestratedSurface, boolean>>
  packId: string | null
  documentIds: readonly string[]
}

function step(
  kind: OrchestrationStepKind,
  surface: OrchestratedSurface,
  input: OrchestrationInput,
  sourceIds: readonly string[],
  blockedReason: string | null,
): OrchestrationStep {
  const granted = input.consent[surface] === true
  if (!granted || blockedReason !== null) {
    return {
      kind,
      surface,
      adapterId: input.adapterId,
      sourceIds: Object.freeze([...sourceIds]),
      requiresConsent: true,
      consentGranted: granted,
      status: 'blocked',
      reason: !granted ? `${surface} consent not granted` : blockedReason,
    }
  }
  return {
    kind,
    surface,
    adapterId: input.adapterId,
    sourceIds: Object.freeze([...sourceIds]),
    requiresConsent: true,
    consentGranted: true,
    status: 'ready',
    reason: null,
  }
}

/** Assembles the ordered plan. Unknown surfaces are dropped, never guessed. */
export function planOrchestration(input: OrchestrationInput): OrchestrationPlan {
  const steps: OrchestrationStep[] = []
  for (const surface of input.surfaces) {
    if (surface === 'documents') {
      steps.push(
        step('manual_ingest', surface, input, [...input.documentIds], null),
        step('local_explain', surface, input, [...input.documentIds], null),
      )
    } else if (surface === 'tax_context') {
      steps.push(
        step(
          'review_gate',
          surface,
          input,
          input.packId === null ? [] : [input.packId],
          input.packId === null ? 'no pack selected' : null,
        ),
        step(
          'local_explain',
          surface,
          input,
          input.packId === null ? [] : [input.packId],
          input.packId === null ? 'no pack selected' : null,
        ),
      )
    }
  }
  const frozen = Object.freeze(steps.map((s) => Object.freeze(s)))
  return Object.freeze({ adapterId: input.adapterId, steps: frozen, degraded: false })
}

/** Marks named steps degraded with reasons; the rest of the plan survives. */
export function isolateFailures(
  plan: OrchestrationPlan,
  failures: Readonly<Record<string, string>>,
): OrchestrationPlan {
  const steps = plan.steps.map((s, i) => {
    const reason = failures[`${s.surface}:${i}`]
    if (reason === undefined || s.status !== 'ready') return s
    return Object.freeze({ ...s, status: 'degraded' as const, reason })
  })
  return Object.freeze({
    adapterId: plan.adapterId,
    steps: Object.freeze(steps),
    degraded: steps.some((s) => s.status === 'degraded'),
  })
}
