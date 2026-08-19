import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Gate 9b-c-c — the E2E sharding contract.
 *
 * At `39dc017` the main Playwright suite collected 2232 tests (up from 1788)
 * and, on one worker, ran past `timeout-minutes: 20`. GitHub killed the job:
 * the run is recorded as `cancelled`, and no test had failed. The approved
 * remedy was to split the suite across runners — NOT to raise the cap, drop a
 * project, or thin the suite.
 *
 * Gate 9b-d-c widened that split from two shards to THREE. At `64af9d3` the
 * per-account ledger took the suite to 2532 tests and shard 1/2 was killed at
 * 20m16s — again with no failing test — while shard 2/2 finished in 15m10s.
 * The count was even; the COST was not, because Playwright had put the three
 * desktop/tablet projects in one shard and the three phone projects in the
 * other. Three was chosen over four: it restores the margin for one extra
 * runner instead of two.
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

/**
 * The EXACT resolved Playwright version, read from the lockfile rather than
 * restated here. A hand-copied constant would drift the moment someone bumped
 * the dependency, and the whole point of these assertions is that the image
 * and the package can never disagree.
 */
const lockfile = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as {
  packages: Record<string, { version?: string }>
}
const PLAYWRIGHT_VERSION = lockfile.packages['node_modules/@playwright/test']?.version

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

/** The single place the expected shard count lives. */
const SHARDS = 3

describe(`the main suite is split into exactly ${SHARDS} Playwright shards`, () => {
  it('declares a three-value shard matrix, and only three', () => {
    const matrix = /matrix:\s*\n\s*shard:\s*\[([^\]]*)\]/.exec(codeOnly)
    expect(matrix, 'e2e.yml declares no shard matrix').toBeTruthy()
    const shards = matrix![1]!.split(',').map((v) => v.trim())
    expect(shards).toEqual(['1', '2', '3'])
  })

  it('the run command takes its shard FROM the matrix, never a hardcoded one', () => {
    const sharded = runLines.filter((line) => line.includes('--shard'))
    expect(sharded).toHaveLength(1)
    expect(sharded[0]).toContain(`--shard=\${{ matrix.shard }}/${SHARDS}`)
  })

  it('the denominator in the command matches the size of the matrix', () => {
    // A matrix of three running `--shard=N/2` would silently drop a third of
    // the suite: shard 3/2 does not exist, and the other two would overlap.
    const matrix = /matrix:\s*\n\s*shard:\s*\[([^\]]*)\]/.exec(codeOnly)!
    const declared = matrix[1]!.split(',').map((v) => v.trim()).length
    const denominator = Number(/--shard=\$\{\{ matrix\.shard \}\}\/(\d+)/.exec(codeOnly)![1])
    expect(denominator).toBe(declared)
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

  it('runs every shard side by side, on separate runners', () => {
    expect(codeOnly).toMatch(new RegExp(`max-parallel:\\s*${SHARDS}`))
    // `runs-on` per JOB (the matrixed one plus CAPTCHA), never a shared
    // self-hosted label that would put the shards back on one machine.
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

  it('the reconciliation suite that caused the first overflow is still run', () => {
    expect(codeOnly).not.toMatch(/reconciliation-experience/)
    expect(codeOnly).not.toMatch(/testIgnore/)
  })

  it('the ledger suite that caused THIS overflow is still run, not excluded', () => {
    // Widening the split is the fix. Dropping the specs that made it necessary
    // would be the opposite of one.
    expect(codeOnly).not.toMatch(/account-ledger/)
    expect(codeOnly).not.toMatch(/ledger-/)
  })

  it('a spec name may only appear in a step TITLE, never where it could select tests', () => {
    // `- name: Main e2e suite, shard N of 3 (includes e2e/pwa.spec.ts)` is a
    // description and is fine. A spec name in a `run:`, a `testMatch` or a
    // `testIgnore` would mean the workflow, not Playwright, decides what runs.
    const selecting = codeOnly
      .split('\n')
      .filter((line) => /\.spec\.ts/.test(line))
      .filter((line) => !/^\s*- name:/.test(line))
    expect(selecting).toEqual([])
    expect(codeOnly).not.toMatch(/testMatch|testIgnore/)
  })
})

/**
 * Gate 9b-e-c1 — the browsers come from a pinned official image, not from an
 * `apt` call on the runner.
 *
 * `playwright install --with-deps` stalled twice: once for 18m51s on a single
 * job (run 32256776411 attempt 1) and once for ~19m45s on three of four jobs
 * (run 32269573326), neither time reaching a test. The image already contains
 * the browsers and their system libraries, so the installer and the cache that
 * fed it are gone. These assertions stop them coming back, and stop the image
 * drifting away from the version the project actually resolves.
 */
describe('every job runs in the pinned official Playwright container', () => {
  const containerImages = [...codeOnly.matchAll(/image:\s*(\S+)/g)].map((m) => m[1]!)

  it('the lockfile pins a resolvable Playwright version', () => {
    expect(PLAYWRIGHT_VERSION, '@playwright/test missing from package-lock.json').toMatch(
      /^\d+\.\d+\.\d+$/,
    )
  })

  it('both jobs declare a container', () => {
    expect([...codeOnly.matchAll(/container:/g)]).toHaveLength(2)
    expect(containerImages).toHaveLength(2)
  })

  it('the image is the OFFICIAL Microsoft one, never a third party or a local build', () => {
    for (const image of containerImages) {
      expect(image).toMatch(/^mcr\.microsoft\.com\/playwright:/)
    }
  })

  it('the image tag matches the lockfile version EXACTLY', () => {
    // A browser built for a different Playwright than the project resolves is
    // the one regression this change must not introduce.
    for (const image of containerImages) {
      expect(image).toBe(`mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble`)
    }
  })

  it('every job uses the SAME image', () => {
    expect(new Set(containerImages).size).toBe(1)
  })

  it('the image is never floating — no `latest`, no bare tag', () => {
    for (const image of containerImages) {
      expect(image).not.toMatch(/:latest$/)
      expect(image).toMatch(/:v\d+\.\d+\.\d+-noble$/)
    }
  })

  it('the base is noble, as the pinned tag says', () => {
    for (const image of containerImages) expect(image).toMatch(/-noble$/)
  })

  it('each container passes --ipc=host, per Playwright own recommendation', () => {
    expect([...codeOnly.matchAll(/options:\s*--ipc=host/g)]).toHaveLength(2)
  })

  it('no job installs browsers or system libraries any more', () => {
    // The stall was here. It must not return in any form.
    const steps = codeOnly.split('\n').filter((line) => /^\s*(run|uses):/.test(line))
    for (const step of steps) {
      expect(step, `a step still installs Playwright: ${step}`).not.toMatch(/playwright install/)
      expect(step, `a step still installs deps: ${step}`).not.toMatch(/install-deps/)
      expect(step, `a step still calls apt: ${step}`).not.toMatch(/apt-get|apt /)
      expect(step, `a step still uses sudo: ${step}`).not.toMatch(/\bsudo\b/)
    }
  })

  it('the redundant browser cache is gone', () => {
    // The image supplies the browsers; caching them into a different path
    // would be dead weight at best and a shadowing browser at worst.
    expect(codeOnly).not.toMatch(/actions\/cache/)
    expect(codeOnly).not.toMatch(/ms-playwright/)
  })

  it('nothing redirects Playwright away from the image browsers', () => {
    // The image sets PLAYWRIGHT_BROWSERS_PATH=/ms-playwright itself; the
    // workflow must not override it.
    expect(codeOnly).not.toMatch(/PLAYWRIGHT_BROWSERS_PATH/)
  })

  it('the real setup still runs: checkout, node, npm ci', () => {
    expect(codeOnly).toMatch(/actions\/checkout@/)
    expect(codeOnly).toMatch(/actions\/setup-node@/)
    expect(codeOnly).toMatch(/run:\s*npm ci/)
  })

  it('no retry, sleep or shell timeout was added to paper over the stall', () => {
    const steps = codeOnly.split('\n').filter((line) => /^\s*run:/.test(line))
    for (const step of steps) {
      expect(step).not.toMatch(/\bsleep\b|\btimeout \d|--retries/)
    }
  })
})

describe('the CAPTCHA-stub suite runs exactly once', () => {
  it('is invoked from exactly one `run:` line', () => {
    const captchaRuns = runLines.filter((line) => line.includes('playwright.captcha.config.ts'))
    expect(captchaRuns).toHaveLength(1)
  })

  it('lives in exactly one job, and that job carries no matrix', () => {
    const jobsSection = codeOnly.slice(codeOnly.indexOf('\njobs:'))
    const jobs = jobsSection.split(/\n(?=[ ]{2}[a-zA-Z][\w-]*:\s*\n)/).slice(1)
    const captchaJobs = jobs.filter((job) => job.includes('playwright.captcha.config.ts'))
    expect(captchaJobs).toHaveLength(1)
    expect(captchaJobs[0]!, 'the CAPTCHA job is matrixed — it would run N times').not.toMatch(
      /matrix:/,
    )
  })

  it('does not wait on the shards — no `needs:` serialising it behind them', () => {
    const jobsSection = codeOnly.slice(codeOnly.indexOf('\njobs:'))
    const jobs = jobsSection.split(/\n(?=[ ]{2}[a-zA-Z][\w-]*:\s*\n)/).slice(1)
    const captchaJob = jobs.find((job) => job.includes('playwright.captcha.config.ts'))!
    expect(captchaJob).not.toMatch(/needs:/)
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
