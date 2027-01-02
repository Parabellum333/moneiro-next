#!/usr/bin/env node
/**
 * Etapa 10B — the CI-facing `npm audit` gate. Read-only: runs
 * `npm audit --json` (never `--fix`, never `--force`), diffs it against
 * the checked-in baseline (scripts/security/npm-audit-baseline.json) via
 * auditBaselineDiff.mjs's pure logic, and fails ONLY on:
 *   - a genuinely NEW finding (not in the baseline), or
 *   - an EXISTING finding whose severity increased.
 * A resolved (no-longer-present) finding is reported but never fails —
 * a fixed vulnerability must never look like a regression. The full raw
 * `npm audit` JSON is never written to the repository or to any
 * artifact — only this structured, already-public-advisory-only summary
 * is printed (npm audit's own output contains no secret of any kind:
 * package names, advisory ids/titles/severities, all public information
 * from the npm registry / GitHub Advisory Database).
 *
 * Usage: node scripts/security/checkNpmAuditBaseline.mjs
 * Exit 0: no new/escalated finding. Exit 1: otherwise, or if `npm audit`
 * itself cannot run (e.g. registry unreachable) — a baseline check that
 * silently "passes" when it couldn't actually run would be worse than
 * useless.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { countDistinctAdvisories, diffAuditFindings, extractFindings, parseAuditReport } from './auditBaselineDiff.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '../..')
const BASELINE_PATH = resolve(__dirname, 'npm-audit-baseline.json')

function runNpmAudit() {
  // `npm audit` exits non-zero whenever ANY vulnerability exists — that is
  // expected and not itself a failure here (the validated baseline diff decides
  // pass/fail), so stdout is captured regardless of exit code.
  try {
    return execFileSync('npm', ['audit', '--json', '--offline=false', '--audit=true'], {
      cwd: root,
      encoding: 'utf8',
      shell: true,
      maxBuffer: 10 * 1024 * 1024,
    })
  } catch (err) {
    // execFileSync throws on non-zero exit, but `npm audit`'s own stdout
    // (the JSON we need) is still attached to the error object.
    if (err.stdout) return err.stdout
    throw err
  }
}

function main() {
  let auditJson
  try {
    auditJson = parseAuditReport(runNpmAudit())
  } catch {
    console.error('[audit-baseline] FATAL: live npm audit unavailable or report invalid. No security verdict; retry with registry access.')
    process.exit(1)
  }

  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))
  const current = extractFindings(auditJson)
  const result = diffAuditFindings(baseline.findings, current)

  if (result.resolvedFindings.length > 0) {
    console.log(`[audit-baseline] ${result.resolvedFindings.length} previously-baselined finding(s) no longer present (fixed upstream) — informational, not a failure:`)
    for (const f of result.resolvedFindings) console.log(`  - ${f.package} (advisory ${f.source}, was ${f.severity})`)
  }

  if (!result.ok) {
    if (result.newFindings.length > 0) {
      console.error(`[audit-baseline] ${result.newFindings.length} NEW finding(s) not in the baseline:`)
      for (const f of result.newFindings) {
        console.error(`  - ${f.package} (advisory ${f.source}, ${f.severity}): ${f.title}`)
      }
    }
    if (result.escalatedFindings.length > 0) {
      console.error(`[audit-baseline] ${result.escalatedFindings.length} finding(s) increased in severity:`)
      for (const f of result.escalatedFindings) {
        console.error(`  - ${f.package} (advisory ${f.source}): ${f.previousSeverity} -> ${f.severity}`)
      }
    }
    console.error('')
    console.error('[audit-baseline] Never run `npm audit fix` in CI. If this is a real new/worsened')
    console.error('finding, triage it manually and, only if accepted, add it to')
    console.error('scripts/security/npm-audit-baseline.json in its own reviewed commit.')
    process.exit(1)
  }

  // Two real counts, deliberately both printed: `current.length` is the
  // fine-grained (package, source) count the gate itself compares against
  // (see auditBaselineDiff.mjs's own doc comment for why); the advisory
  // count is the coarser, human-facing "how many real GHSAs is this"
  // number — npm audit's own metadata.vulnerabilities.total is a THIRD,
  // still-different count (distinct PACKAGES flagged, including ones like
  // react-router-dom that inherit a flag without their own advisory).
  // Etapa 10B.1 reconciled this project's own exact numbers; see
  // docs/security.md § 5S.15.1.
  console.log(
    `[audit-baseline] OK — ${current.length} finding(s) (${countDistinctAdvisories(current)} distinct real advisor${countDistinctAdvisories(current) === 1 ? 'y' : 'ies'}), all already in the baseline, none escalated.`,
  )
}

main()
