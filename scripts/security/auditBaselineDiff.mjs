/**
 * Etapa 10B — pure diff logic for the `npm audit` baseline gate. Kept
 * separate from the CLI entrypoint (checkNpmAuditBaseline.mjs) so it can
 * be unit-tested with synthetic fixtures — never a real `npm audit`
 * network call in a test (per this etapa's own "the parser must be
 * tested with synthetic fixtures" requirement).
 *
 * A "finding" here is identified by (package, source) — `source` is npm's
 * own internal numeric id for one `via` record. This is deliberately
 * FINER than the real advisory (GHSA) count: Etapa 10B.1 reconciled this
 * project's own real numbers exactly — `brace-expansion` carries 4
 * distinct npm `source` ids, but they represent only 2 DISTINCT REAL
 * advisories (GHSA-mh99-v99m-4gvg and GHSA-rgw5-rvv9-x895), because npm
 * splits a single advisory into one `source` record PER AFFECTED SEMVER
 * RANGE the installed tree can resolve to — not one per advisory. Keying
 * at the finer (package, source) granularity, not the real-advisory (GHSA
 * URL) one, is a deliberate choice: it is the npm-audit-native identifier
 * (present on every `via` entry, requiring no extra parsing), and staying
 * this fine can only ever make the gate MORE sensitive to a genuine
 * change (a range split appearing/disappearing) than deduplicating by
 * GHSA URL would — never less. `countDistinctAdvisories` below recovers
 * the coarser, human-facing "N real advisories" count for reporting,
 * without changing what the gate itself keys on. A dependency-chain-only
 * `via` entry (a bare string, e.g. `react-router-dom`'s
 * `via: ["react-router"]`) is never a finding on its own — only object
 * entries with a real `source` are.
 */

const SEVERITY_RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 }

/** @typedef {{ package: string, source: number, severity: string, title: string, advisory?: string }} Finding */

/** Flattens a real `npm audit --json` payload's `vulnerabilities` map into
 *  the flat finding list this module compares. `advisory` (the real GHSA
 *  URL) is captured for reporting/grouping, never used as the diff key. */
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
          advisory: via.url,
        })
      }
    }
  }
  return findings
}

/**
 * The human-facing "N real advisories" count — groups (package, source)
 * findings by their real GHSA URL, so brace-expansion's 4 npm-internal
 * `source` records collapse back to the 2 real advisories they actually
 * represent. Reporting-only; `diffAuditFindings` never uses this
 * grouping as its own comparison key (see this file's own top comment
 * for why the finer key is the deliberate, safer choice).
 */
export function countDistinctAdvisories(findings) {
  return new Set(findings.map((f) => f.advisory ?? `${f.package}#${f.source}`)).size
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

/** Parse an actual npm audit v2 report, never an npm CLI error payload.
 * The pure extractFindings helper intentionally accepts synthetic minimal
 * fixtures; the network-facing gate must validate the full report first.
 */
export function parseAuditReport(raw) {
  const report = JSON.parse(raw)
  const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (!isRecord(report) || report.auditReportVersion !== 2 || 'error' in report ||
      !isRecord(report.vulnerabilities) || !isRecord(report.metadata?.vulnerabilities)) {
    throw new Error('npm audit did not produce a complete v2 report')
  }
  const counts = report.metadata.vulnerabilities
  const severities = Object.keys(SEVERITY_RANK)
  if (![...severities, 'total'].every((key) => Number.isSafeInteger(counts[key]) && counts[key] >= 0) ||
      severities.reduce((sum, key) => sum + counts[key], 0) !== counts.total ||
      Object.keys(report.vulnerabilities).length !== counts.total) {
    throw new Error('npm audit vulnerability counts are inconsistent')
  }
  for (const vulnerability of Object.values(report.vulnerabilities)) {
    if (!isRecord(vulnerability) || !Array.isArray(vulnerability.via) || vulnerability.via.length === 0 ||
        !vulnerability.via.every((via) =>
          (typeof via === 'string' && via.length > 0) ||
          (isRecord(via) && Number.isSafeInteger(via.source) && via.source > 0 &&
            Object.hasOwn(SEVERITY_RANK, via.severity) && typeof via.title === 'string' && via.title.length > 0)
        )) {
      throw new Error('npm audit contains an invalid vulnerability record')
    }
  }
  return report
}
