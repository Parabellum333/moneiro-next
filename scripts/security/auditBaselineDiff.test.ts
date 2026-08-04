import { describe, expect, it } from 'vitest'
import { countDistinctAdvisories, diffAuditFindings, extractFindings } from './auditBaselineDiff.mjs'

/**
 * Etapa 10B — synthetic fixtures only. Never a real `npm audit` call
 * here (that would make this test non-deterministic and network-
 * dependent) — see checkNpmAuditBaseline.mjs for the real CLI wiring.
 */

describe('extractFindings', () => {
  it('flattens object `via` entries with a numeric source into findings', () => {
    const audit = {
      vulnerabilities: {
        'fake-pkg': {
          via: [{ source: 111, severity: 'high', title: 'fake advisory' }],
        },
      },
    }
    expect(extractFindings(audit)).toEqual([
      { package: 'fake-pkg', source: 111, severity: 'high', title: 'fake advisory' },
    ])
  })

  it('ignores bare-string `via` entries (dependency-chain references, not real advisories)', () => {
    const audit = {
      vulnerabilities: {
        'fake-pkg-dom': { via: ['fake-pkg'] },
      },
    }
    expect(extractFindings(audit)).toEqual([])
  })

  it('a package with multiple distinct advisories yields one finding per advisory', () => {
    const audit = {
      vulnerabilities: {
        'multi-cve-pkg': {
          via: [
            { source: 1, severity: 'high', title: 'CVE A' },
            { source: 2, severity: 'moderate', title: 'CVE B' },
          ],
        },
      },
    }
    expect(extractFindings(audit)).toHaveLength(2)
  })

  it('handles an empty/clean audit payload', () => {
    expect(extractFindings({ vulnerabilities: {} })).toEqual([])
  })
})

describe('diffAuditFindings', () => {
  const baseline = [
    { package: 'known-pkg', source: 100, severity: 'high', title: 'known issue' },
  ]

  it('ok=true when current exactly matches baseline', () => {
    const result = diffAuditFindings(baseline, [
      { package: 'known-pkg', source: 100, severity: 'high', title: 'known issue' },
    ])
    expect(result.ok).toBe(true)
    expect(result.newFindings).toEqual([])
    expect(result.escalatedFindings).toEqual([])
    expect(result.resolvedFindings).toEqual([])
  })

  it('a genuinely new (package, source) fails with ok=false and lists it under newFindings', () => {
    const result = diffAuditFindings(baseline, [
      { package: 'known-pkg', source: 100, severity: 'high', title: 'known issue' },
      { package: 'new-pkg', source: 999, severity: 'critical', title: 'brand new CVE' },
    ])
    expect(result.ok).toBe(false)
    expect(result.newFindings).toEqual([
      { package: 'new-pkg', source: 999, severity: 'critical', title: 'brand new CVE' },
    ])
    expect(result.escalatedFindings).toEqual([])
  })

  it('the same (package, source) at a HIGHER severity fails as an escalation', () => {
    const result = diffAuditFindings(baseline, [
      { package: 'known-pkg', source: 100, severity: 'critical', title: 'known issue, now worse' },
    ])
    expect(result.ok).toBe(false)
    expect(result.escalatedFindings).toEqual([
      { package: 'known-pkg', source: 100, severity: 'critical', title: 'known issue, now worse', previousSeverity: 'high' },
    ])
  })

  it('the same (package, source) at a LOWER severity is not a failure', () => {
    const result = diffAuditFindings(baseline, [
      { package: 'known-pkg', source: 100, severity: 'moderate', title: 'known issue, downgraded' },
    ])
    expect(result.ok).toBe(true)
    expect(result.escalatedFindings).toEqual([])
  })

  it('a baseline finding no longer present is resolvedFindings — never a failure', () => {
    const result = diffAuditFindings(baseline, [])
    expect(result.ok).toBe(true)
    expect(result.newFindings).toEqual([])
    expect(result.resolvedFindings).toEqual(baseline)
  })

  it('a fully clean baseline and a fully clean current audit is ok', () => {
    expect(diffAuditFindings([], []).ok).toBe(true)
  })
})

describe('advisory vs. vulnerability-instance distinction (Etapa 10B.1 reconciliation)', () => {
  // Mirrors this project's own real audit shape exactly: `brace-expansion`
  // carries 4 npm-internal `source` ids but only 2 DISTINCT REAL
  // advisories — npm splits one advisory into one `source` record per
  // affected semver range, not per advisory (docs/security.md § 5S.15.1).
  const realShapeAudit = {
    vulnerabilities: {
      'brace-expansion': {
        via: [
          { source: 1, severity: 'high', title: 'DoS A', url: 'https://github.com/advisories/GHSA-aaaa' },
          { source: 2, severity: 'high', title: 'DoS A', url: 'https://github.com/advisories/GHSA-aaaa' },
          { source: 3, severity: 'high', title: 'DoS B', url: 'https://github.com/advisories/GHSA-bbbb' },
          { source: 4, severity: 'high', title: 'DoS B', url: 'https://github.com/advisories/GHSA-bbbb' },
        ],
      },
      postcss: {
        via: [{ source: 5, severity: 'moderate', title: 'sourceMappingURL', url: 'https://github.com/advisories/GHSA-cccc' }],
      },
      'react-router': {
        via: [{ source: 6, severity: 'high', title: 'CSRF bypass', url: 'https://github.com/advisories/GHSA-dddd' }],
      },
      // Inherits its flag from depending on react-router — contributes NO
      // advisory or source of its own (a bare dependency-chain string).
      'react-router-dom': { via: ['react-router'] },
    },
  }

  it('extractFindings yields 6 vulnerability-instance entries — one per npm `source` id, not one per real advisory', () => {
    const findings = extractFindings(realShapeAudit)
    expect(findings).toHaveLength(6)
    expect(findings.every((f) => typeof f.source === 'number')).toBe(true)
  })

  it('countDistinctAdvisories collapses the 6 instances down to 4 real advisories — matching this project’s own reconciled numbers', () => {
    const findings = extractFindings(realShapeAudit)
    expect(countDistinctAdvisories(findings)).toBe(4)
  })

  it('react-router-dom (a bare string `via` entry) contributes zero findings of its own — it only inherits react-router’s', () => {
    const findings = extractFindings(realShapeAudit)
    expect(findings.some((f) => f.package === 'react-router-dom')).toBe(false)
  })

  it('the diff gate itself stays keyed on the finer (package, source) granularity — a real safety property, not an oversight', () => {
    // If the SAME real advisory (same URL) later affects a THIRD semver
    // range (a genuinely new npm `source` id, still the same GHSA), the
    // finer key correctly flags it as new — collapsing by advisory URL
    // instead would have silently hidden it since "that GHSA is already
    // baselined." This is exactly why extractFindings/diffAuditFindings
    // never dedupe by `advisory`.
    const baseline = extractFindings(realShapeAudit)
    const withANewRangeSplit = extractFindings({
      vulnerabilities: {
        ...realShapeAudit.vulnerabilities,
        'brace-expansion': {
          via: [
            ...realShapeAudit.vulnerabilities['brace-expansion'].via,
            { source: 999, severity: 'high', title: 'DoS A', url: 'https://github.com/advisories/GHSA-aaaa' },
          ],
        },
      },
    })
    const result = diffAuditFindings(baseline, withANewRangeSplit)
    expect(result.ok).toBe(false)
    expect(result.newFindings).toEqual([
      { package: 'brace-expansion', source: 999, severity: 'high', title: 'DoS A', advisory: 'https://github.com/advisories/GHSA-aaaa' },
    ])
  })
})
