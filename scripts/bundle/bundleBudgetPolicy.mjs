/**
 * Premium 1.0 Gate 4b — pure hybrid threshold policy (owner-approved
 * "Faza H" thresholds). Every function here works on plain byte numbers —
 * no fs/zlib, so it's directly unit-testable.
 */

const RANK = { pass: 0, warning: 1, fail: 2 }

/** The worse of any number of verdicts wins. */
export function combineVerdicts(...verdicts) {
  return verdicts.reduce((worst, v) => (RANK[v] > RANK[worst] ? v : worst), 'pass')
}

/** A plain absolute ceiling check. A decrease, or staying under warning, is
 *  always 'pass' — reductions are informational, never a failure. */
export function verdictAbsolute(valueBytes, warningBytes, failBytes) {
  if (valueBytes > failBytes) return 'fail'
  if (valueBytes > warningBytes) return 'warning'
  return 'pass'
}

/** Percent growth vs. a versioned baseline. A baseline of 0 (or a value at
 *  or under the baseline) never fails on this check alone. */
export function verdictPercentVsBaseline(valueBytes, baselineBytes, warningPct, failPct) {
  if (baselineBytes <= 0 || valueBytes <= baselineBytes) return 'pass'
  const growth = (valueBytes - baselineBytes) / baselineBytes
  if (growth > failPct) return 'fail'
  if (growth > warningPct) return 'warning'
  return 'pass'
}

/**
 * The one hybrid rule this gate approved for "total application JS":
 * FAIL if over the absolute fail ceiling OR over +30% vs. baseline;
 * WARNING if over the absolute warning ceiling OR over +15% vs. baseline;
 * PASS otherwise. Either condition at a level is enough to trigger it.
 */
export function verdictHybrid(valueBytes, { warningBytes, failBytes, baselineBytes, warningPct, failPct }) {
  return combineVerdicts(
    verdictAbsolute(valueBytes, warningBytes, failBytes),
    verdictPercentVsBaseline(valueBytes, baselineBytes, warningPct, failPct),
  )
}
