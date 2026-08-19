import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Gate 9b-c-c — the E2E sharding contract.
 *
 * At `39dc017` the main Playwright suite collected 2232 tests (up from 1788)
 * and, on one worker, ran past `timeout-minutes: 20`. GitHub killed the job:
 * the run is recorded as `cancelled`, and no test had failed. The approved
 * remedy was to split the suite across two runners — NOT to raise the cap,
 * drop a project, or thin the suite.
 *
 * That makes the sharding a contract rather than a convenience, and this file
 * is what keeps it one. Every assertion below is aimed at a specific way the
 * fix could be quietly undone: the cap crept up, a second worker appeared, the
 * matrix lost a shard, a `--grep`/`--project` filter narrowed what runs, or
 * the CAPTCHA suite started running twice.
 *
 * Static text analysis of the checked-in YAML, matching the convention of
 * `workflowSecurity.test.ts` in this same directory: no YAML parser (this repo
 * declares none, and may not add a dependency here), no network, no GitHub API.
 */

const ROOT = process.cwd()
const workflow = readFileSync(resolve(ROOT, '.github/workflows/e2e.yml'), 'utf8')
const playwrightConfig = readFileSync(resolve(ROOT, 'playwright.config.ts'), 'utf8')

/** The YAML with every full-line comment removed — the prose here legitimately
 *  names the things the code must not contain. */
const codeOnly = workflow
  .split('\n')
  .filter((line) => !/^\s*#/.test(line))
  .join('\n')

/** The `run:` lines of the main-suite job (the only place a filter could hide). */
const runLines = codeOnly
  .split('\n')
  .filter((line) => /^\s*run:\s*npx playwright test/.test(line))
  .map((line) => line.trim())

describe('the main suite is split into exactly two Playwright shards', () => {
  it('declares a two-value shard matrix, and only two', () => {
    const matrix = /matrix:\s*\n\s*shard:\s*\[([^\]]*)\]/.exec(codeOnly)
    expect(matrix, 'e2e.yml declares no shard matrix').toBeTruthy()
    const shards = matrix![1]!.split(',').map((v) => v.trim())
    expect(shards).toEqual(['1', '2'])
  })

  it('the run command takes its shard FROM the matrix, never a hardcoded one', () => {
    const sharded = runLines.filter((line) => line.includes('--shard'))
    expect(sharded).toHaveLength(1)
    expect(sharded[0]).toContain('--shard=${{ matrix.shard }}/2')
  })

  it('lets Playwright distribute the tests — no manual split by file or project', () => {
    // A file list or a `--project` filter here would mean this workflow, not
    // Playwright, decides what each shard runs — and a spec added later would
    // land outside the split without anyone noticing.
    for (const line of runLines) {
      expect(line, `a shard command names specs explicitly: ${line}`).not.toMatch(/\.spec\.ts/)
      expect(line, `a shard command filters by project: ${line}`).not.toMatch(/--project/)
    }
  })

  it('each shard fails independently', () => {
    expect(codeOnly).toMatch(/fail-fast:\s*false/)
  })

  it('runs the two shards side by side, on separate runners', () => {
    expect(codeOnly).toMatch(/max-parallel:\s*2/)
    // `runs-on` per job, never a shared self-hosted runner label that would
    // put both shards back on one machine.
    expect([...codeOnly.matchAll(/runs-on:\s*ubuntu-latest/g)]).toHaveLength(2)
  })

  it('publishes a distinctly named report per shard', () => {
    const names = [...codeOnly.matchAll(/name:\s*(playwright-report[\w${}.\- ]*)/g)].map((m) =>
      m[1]!.trim(),
    )
    expect(names).toContain('playwright-report-main-shard-${{ matrix.shard }}')
    expect(names).toContain('playwright-report-captcha')
    expect(new Set(names).size, 'two jobs share one artifact name').toBe(names.length)
  })
})

describe('the sharding buys time from runners, never from coverage', () => {
  it('the 20-minute cap is unchanged on every job', () => {
    const timeouts = [...codeOnly.matchAll(/timeout-minutes:\s*(\d+)/g)].map((m) => Number(m[1]))
    expect(timeouts.length).toBeGreaterThanOrEqual(2)
    for (const t of timeouts) expect(t).toBe(20)
  })

  it('no job asks for more Playwright workers than it had before', () => {
    // The worker count is Playwright's own default, `ceil(cpus / 2)` — 1 on
    // GitHub's 2-core ubuntu-latest, which is what the 39dc017 run reported.
    // Nothing here may override it: this fix must not smuggle in parallelism
    // inside a runner, which is where flakiness lives.
    expect(codeOnly).not.toMatch(/--workers/)
    expect(codeOnly).not.toMatch(/PLAYWRIGHT_WORKERS/)
    const configured = /^\s*workers:\s*(\d+)/m.exec(playwrightConfig)
    if (configured) expect(Number(configured[1])).toBe(1)
  })

  it('no test is filtered out of the run', () => {
    for (const line of runLines) {
      expect(line, `a shard command greps: ${line}`).not.toMatch(/--grep/)
      expect(line, `a shard command ignores a snapshot/spec set: ${line}`).not.toMatch(
        /--ignore-snapshots|--last-failed|--only-changed/,
      )
    }
  })

  it('every viewport project is still declared', () => {
    const projects = [...playwrightConfig.matchAll(/name:\s*'([\w-]+)'/g)].map((m) => m[1])
    expect(projects.sort()).toEqual([
      'desktop-1366',
      'desktop-1440',
      'phone-320',
      'phone-390',
      'phone-430',
      'tablet-768',
    ])
  })

  it('the reconciliation suite that caused the overflow is still run, not excluded', () => {
    expect(codeOnly).not.toMatch(/reconciliation-experience/)
    expect(codeOnly).not.toMatch(/testIgnore/)
  })
})

describe('the CAPTCHA-stub suite runs exactly once', () => {
  it('is invoked from exactly one place', () => {
    const captchaRuns = runLines.filter((line) => line.includes('playwright.captcha.config.ts'))
    expect(captchaRuns).toHaveLength(1)
  })

  it('is NOT inside the sharded job, which would run it twice', () => {
    const jobsSection = codeOnly.slice(codeOnly.indexOf('\njobs:'))
    const jobs = jobsSection.split(/\n(?=[ ]{2}[a-zA-Z][\w-]*:\s*\n)/).slice(1)
    const shardedJob = jobs.find((job) => job.includes('matrix:'))
    expect(shardedJob, 'no matrixed job found').toBeTruthy()
    expect(shardedJob!).not.toContain('playwright.captcha.config.ts')
  })

  it('keeps its own config, and its own port', () => {
    const captchaConfig = readFileSync(resolve(ROOT, 'playwright.captcha.config.ts'), 'utf8')
    expect(captchaConfig).toContain('4174')
    expect(captchaConfig).toContain("testDir: './e2e-captcha'")
  })
})
