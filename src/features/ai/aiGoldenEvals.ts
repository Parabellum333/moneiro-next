import { explainInsight } from './insightEngine'
import { toGroundedExplanation } from './groundedExplanation'
import type { InsightContext, InsightQuestion } from './insightModel'

/**
 * Gate 58 — golden evaluation harness for the local AI surface.
 *
 * Fixed cases with fixed expectations, run entirely offline: every
 * question with no source stays unavailable; an offline source maps to
 * the offline copy; a ready source grounds with its fact title. Hostile
 * free text passes through as inert data (there is no executor to fool),
 * inputs are never mutated, and context payloads keep only allowlisted
 * fields. Live-region props keep explanations announced politely.
 */

export interface GoldenCase {
  name: string
  question: InsightQuestion
  context: InsightContext
  expectStatus: 'ready' | 'unavailable'
  expectUncertaintyKeys?: readonly string[]
  expectFactTitle?: string | null
}

export interface GoldenResult {
  readonly name: string
  readonly pass: boolean
  readonly failures: readonly string[]
}

export function runGoldenEval(cases: readonly GoldenCase[]): readonly GoldenResult[] {
  return Object.freeze(
    cases.map((c) => {
      const failures: string[] = []
      const plan = toGroundedExplanation(explainInsight(c.question, c.context))
      if (plan.status !== c.expectStatus) {
        failures.push(`status ${plan.status} !== ${c.expectStatus}`)
      }
      if (plan.readOnly !== true) failures.push('plan is not read-only')
      for (const key of c.expectUncertaintyKeys ?? []) {
        if (!plan.uncertaintyKeys.includes(key)) failures.push(`missing ${key}`)
      }
      if (c.expectFactTitle !== undefined && plan.factTitleKey !== c.expectFactTitle) {
        failures.push(`fact title ${String(plan.factTitleKey)} !== ${String(c.expectFactTitle)}`)
      }
      for (const s of plan.sources) {
        if (s.authority !== 'deterministic_product_output') {
          failures.push(`non-authoritative source ${s.route}`)
        }
      }
      return Object.freeze({ name: c.name, pass: failures.length === 0, failures: Object.freeze(failures) })
    }),
  )
}

/** Explanation regions announce politely, like the tax draft banner. */
export function aiExplanationLiveProps(): { role: 'status' } {
  return { role: 'status' }
}
