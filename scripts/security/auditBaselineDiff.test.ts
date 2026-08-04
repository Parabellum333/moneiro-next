import { describe, expect, it } from 'vitest'
import { diffAuditFindings, extractFindings } from './auditBaselineDiff.mjs'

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
