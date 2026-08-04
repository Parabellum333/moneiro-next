/**
 * Etapa 10B — pure diff logic for the `npm audit` baseline gate. Kept
 * separate from the CLI entrypoint (checkNpmAuditBaseline.mjs) so it can
 * be unit-tested with synthetic fixtures — never a real `npm audit`
 * network call in a test (per this etapa's own "the parser must be
 * tested with synthetic fixtures" requirement).
 *
 * A "finding" is identified by (package, source) — `source` is the npm
 * registry/GitHub Advisory Database's own numeric advisory id, already
 * stable per-advisory (confirmed empirically: `brace-expansion` carries
 * 4 distinct `source` ids for 4 distinct advisories affecting different
 * version ranges of the same package — package name alone is not a fine
 * enough key). A dependency-chain-only `via` entry (a bare string, e.g.
 * `react-router-dom`'s `via: ["react-router"]`) is never a finding on
 * its own — only object entries with a real `source` are.
 */

const SEVERITY_RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 }

/** @typedef {{ package: string, source: number, severity: string, title: string }} Finding */

/** Flattens a real `npm audit --json` payload's `vulnerabilities` map into
 *  the flat finding list this module compares. */
export function extractFindings(auditJson) {
  const findings = []
  for (const [pkg, vuln] of Object.entries(auditJson.vulnerabilities ?? {})) {
    for (const via of vuln.via ?? []) {
      if (typeof via === 'object' && via !== null && typeof via.source === 'number') {
        findings.push({
          package: pkg,
          source: via.source,
          severity: via.severity,
          title: via.title,
        })
      }
    }
  }
  return findings
}

const keyOf = (f) => `${f.package}#${f.source}`

/**
 * Compares the current findings against the checked-in baseline.
 * - A finding present now but absent from the baseline is `newFindings`.
 * - A finding present in both, but at a higher severity now, is
 *   `escalatedFindings` (severity going DOWN, or staying the same,
 *   never fails — only a real increase does).
 * - A baseline finding no longer present is `resolvedFindings` —
 *   informational only, never a failure (a fixed vulnerability must
 *   never be treated as a regression).
 */
export function diffAuditFindings(baselineFindings, currentFindings) {
  const baselineByKey = new Map(baselineFindings.map((f) => [keyOf(f), f]))
  const currentByKey = new Map(currentFindings.map((f) => [keyOf(f), f]))

  const newFindings = []
  const escalatedFindings = []
  for (const [key, current] of currentByKey) {
    const baseline = baselineByKey.get(key)
    if (!baseline) {
      newFindings.push(current)
      continue
    }
    if (SEVERITY_RANK[current.severity] > SEVERITY_RANK[baseline.severity]) {
      escalatedFindings.push({ ...current, previousSeverity: baseline.severity })
    }
  }

  const resolvedFindings = []
  for (const [key, baseline] of baselineByKey) {
    if (!currentByKey.has(key)) resolvedFindings.push(baseline)
  }

  return {
    newFindings,
    escalatedFindings,
    resolvedFindings,
    ok: newFindings.length === 0 && escalatedFindings.length === 0,
  }
}
