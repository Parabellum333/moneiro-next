import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import axe from 'axe-core'
import type { NodeResult, Result, RunOptions } from 'axe-core'

/**
 * Premium 1.0 Gate 4b — the shared Vitest/jsdom accessibility guardrail.
 * Runs axe-core against a rendered surface and enforces the owner-approved
 * policy: `critical`/`serious` always fail; `moderate`/`minor` are compared
 * against the versioned baseline (`./a11yBaseline.json`) — a brand-new rule,
 * or more occurrences than the baseline's `maxCount`, fails; anything at or
 * under the baseline is reported as a visible warning, never swallowed
 * silently. See `docs/ui-quality-guardrails.md` for the full policy.
 */

export interface BaselineEntry {
  /** Which axe runner produced this finding — never used to match across
   *  environments, since jsdom and Chromium runners never share a surface
   *  name (see the naming convention below). */
  environment: 'jsdom' | 'chromium'
  surface: string
  /** Playwright project name (e.g. `desktop-1440`), or `null` when the
   *  finding is viewport-independent (every jsdom entry, and any Chromium
   *  finding reproduced identically on every scanned viewport). */
  viewport: string | null
  rule: string
  /** The stable axe `target` selector this finding was actually observed
   *  on — documentation only, not matched against at runtime (a real DOM
   *  scan's `target` is a full CSS path, too brittle to match exactly). */
  target: string
  impact: 'moderate' | 'minor'
  maxCount: number
  reason: string
  /** Who owns following up on this entry (a component, or "Gate N"). */
  owner: string
  removeByGate: string
}

// `import.meta.url` resolves against jsdom's stubbed browser `location`
// under Vitest's jsdom environment (not a real `file:` URL), so `new URL()`
// against it fails with "The URL must be of scheme file" — `import.meta
// .dirname` (Node 20.11+) is populated directly by Node's own module
// loader instead, unaffected by that stub.
const baseline = JSON.parse(
  readFileSync(join(import.meta.dirname, 'a11yBaseline.json'), 'utf8'),
) as BaselineEntry[]

/**
 * jsdom has no real layout/CSS engine — these two rules are disabled ONLY
 * here, never in `@axe-core/playwright` (real Chromium), where they become
 * meaningful again. Both were verified empirically against a real rendered
 * component under this project's own jsdom setup before being added here —
 * not assumed from axe-core's own documentation.
 *
 * - `color-contrast`: throws inside axe-core itself
 *   (`TypeError: Cannot read properties of null (reading 'canvas')`)
 *   because jsdom does not implement `HTMLCanvasElement.prototype.getContext`
 *   (axe uses a canvas to detect icon-ligature fonts before measuring
 *   contrast). Without this exclusion the rule lands in axe's own
 *   `incomplete` bucket with that exact error, never a real pass/fail —
 *   covered instead by `@axe-core/playwright` (e2e/accessibility.spec.ts),
 *   which runs against real Chromium layout.
 * - `target-size`: does not throw, but "passes" vacuously — jsdom's
 *   `getBoundingClientRect()` always returns a zero-size rect for every
 *   element (no real layout engine), so the rule has no real geometry to
 *   check against WCAG 2.5.8's 24×24 CSS px minimum. A jsdom "pass" here is
 *   a false negative, not a verified touch target — worse than an error,
 *   since it looks green without checking anything. Covered instead by
 *   `@axe-core/playwright`, same as above.
 */
const JSDOM_DISABLED_RULES = ['color-contrast', 'target-size'] as const

const JSDOM_RULES: NonNullable<RunOptions['rules']> = Object.fromEntries(
  JSDOM_DISABLED_RULES.map((id) => [id, { enabled: false }]),
)

export interface ExpectNoA11yViolationsOptions {
  /** Extra axe RunOptions, merged over the jsdom defaults above — only for
   *  a per-surface exclusion that is itself justified inline at the call
   *  site, never a blanket way to silence a real finding. */
  axeOptions?: RunOptions
}

function targetOf(node: NodeResult): string {
  return Array.isArray(node.target) ? node.target.join(' ') : String(node.target)
}

/** No `node.html` (raw outerHTML) anywhere — only the selector and axe's
 *  own generated summary, never a dump of the rendered markup. */
function formatNode(node: NodeResult): string {
  return `    - target: ${targetOf(node)}\n      summary: ${(node.failureSummary ?? '(no summary)').replace(/\n/g, ' ')}`
}

function formatResult(surface: string, result: Result): string {
  const nodes = [...result.nodes]
    .sort((a, b) => targetOf(a).localeCompare(targetOf(b)))
    .map(formatNode)
    .join('\n')
  return [
    `[${surface}] ${result.id} (impact: ${result.impact ?? 'unknown'})`,
    `  ${result.help} — ${result.helpUrl}`,
    nodes,
  ].join('\n')
}

/** jsdom findings are never viewport-scoped — every entry with
 *  `environment: 'jsdom'` and this `surface`/`rule` applies regardless of
 *  its (always-null) `viewport`. */
function baselineFor(surface: string, rule: string): BaselineEntry | undefined {
  return baseline.find((e) => e.environment === 'jsdom' && e.surface === surface && e.rule === rule)
}

/**
 * Scans `container` and throws with a full, deterministic report of every
 * blocking finding if the policy above is violated. Resolves silently
 * (after logging any baselined warnings) otherwise.
 */
export async function expectNoA11yViolations(
  container: Element,
  surface: string,
  options: ExpectNoA11yViolationsOptions = {},
): Promise<void> {
  const runOptions: RunOptions = {
    ...options.axeOptions,
    rules: { ...JSDOM_RULES, ...options.axeOptions?.rules },
  }
  const results = await axe.run(container, runOptions)
  const violations = [...results.violations].sort((a, b) => a.id.localeCompare(b.id))

  const blocking: string[] = []
  const warnings: string[] = []

  for (const result of violations) {
    const impact = result.impact
    if (impact === 'critical' || impact === 'serious') {
      blocking.push(formatResult(surface, result))
      continue
    }
    const ruleImpact: 'moderate' | 'minor' = impact === 'moderate' ? 'moderate' : 'minor'
    const entry = baselineFor(surface, result.id)
    const count = result.nodes.length

    if (!entry) {
      blocking.push(
        `${formatResult(surface, result)}\n  ** NEW finding, not in the baseline — add an entry to src/test/a11yBaseline.json (if accepted) or fix it. **`,
      )
      continue
    }
    if (entry.impact !== ruleImpact) {
      blocking.push(
        `${formatResult(surface, result)}\n  ** impact changed from the baseline (${entry.impact} -> ${ruleImpact}) — update src/test/a11yBaseline.json. **`,
      )
      continue
    }
    if (count > entry.maxCount) {
      blocking.push(
        `${formatResult(surface, result)}\n  ** ${count} occurrence(s) exceeds the baseline's maxCount of ${entry.maxCount}. **`,
      )
      continue
    }
    warnings.push(
      `${formatResult(surface, result)}\n  (baselined: ${count}/${entry.maxCount}, known target: ${entry.target}, owner: ${entry.owner} — ${entry.reason} — target removal: ${entry.removeByGate})`,
    )
  }

  if (warnings.length > 0) {
    console.warn(
      `[a11y] ${surface}: ${warnings.length} baselined moderate/minor finding(s), not blocking:\n\n${warnings.join('\n\n')}`,
    )
  }

  if (blocking.length > 0) {
    throw new Error(
      `[a11y] ${surface}: ${blocking.length} blocking finding(s) (critical/serious, or moderate/minor outside the baseline):\n\n${blocking.join('\n\n')}`,
    )
  }
}
