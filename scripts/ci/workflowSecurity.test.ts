import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 10B — the authoritative, comprehensive structural guard over
 * every `.github/workflows/*.yml` file. Regex/line-based static analysis
 * over the raw YAML text, deliberately NOT a real YAML parse — matching
 * this repo's own established convention for structural source-scanning
 * tests (src/i18n/noHardcodedText.test.ts, noLegacyCallsites.test.ts):
 * no new dependency needed (a real parser, `js-yaml`, only exists
 * transitively via eslint today — relying on an undeclared transitive
 * package would be fragile and this etapa may not add a real
 * dependency), and every workflow file here was hand-authored with
 * consistent, predictable formatting, which regex checks this precise
 * are entirely adequate for. No network, no GitHub API — reads only the
 * files already checked into this repo.
 *
 * Every "block" extraction below splits on a literal, fixed-indentation
 * step marker (`\n      - name:`) via a lookahead with NO inner
 * quantifier — never a `(?:[ \t]+.*\n?)*`-shaped pattern. That nested-
 * quantifier shape is a real, confirmed ReDoS: it hung this exact test
 * file for over a minute against these real files before being rewritten
 * this way — ordinary-looking ".* then optional newline, repeated"
 * patterns are exactly the shape that triggers catastrophic backtracking
 * once a match fails to align at the very end of the block.
 */

const WORKFLOWS_DIR = resolve(process.cwd(), '.github/workflows')

function listWorkflowFiles(): string[] {
  let entries: string[]
  try {
    entries = readdirSync(WORKFLOWS_DIR)
  } catch {
    return []
  }
  return entries.filter((f) => f.endsWith('.yml') || f.endsWith('.yaml')).sort()
}

const files = listWorkflowFiles()
const contents = new Map(files.map((f) => [f, readFileSync(resolve(WORKFLOWS_DIR, f), 'utf8')]))
const packageJson = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
}

/** Splits a workflow's text into per-step chunks on the literal, fixed
 *  6-space step marker this repo's own workflows consistently use — a
 *  plain lookahead on a fixed string, no nested quantifiers. */
function stepBlocks(src: string): string[] {
  return src.split(/\n(?=[ ]{6}- name:)/)
}

/** Splits a workflow's text into per-job chunks on the literal, fixed
 *  2-space job-name marker (`  <job-id>:`). */
function jobBlocks(src: string): string[] {
  const jobsIndex = src.indexOf('\njobs:')
  if (jobsIndex === -1) return []
  const jobsSection = src.slice(jobsIndex)
  return jobsSection.split(/\n(?=[ ]{2}[a-zA-Z][\w-]*:\s*\n)/).slice(1)
}

/**
 * For the "this string must never appear" checks below: strips every
 * full-line `#...` comment (this file's own explanatory prose legitimately
 * names the very things it forbids — that is what makes it explanatory)
 * and the one deliberate exception, the static guard step's own
 * `FORBIDDEN='...'` pattern-definition line in supabase-local.yml, which
 * must contain these substrings as literal DATA in order to grep for
 * them — that is a detection pattern, not an invocation.
 */
function codeOnly(src: string): string {
  return src
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .filter((line) => !line.includes('FORBIDDEN='))
    .join('\n')
}

describe('workflow files exist and are non-trivial', () => {
  it('at least one workflow file exists under .github/workflows/', () => {
    expect(files.length).toBeGreaterThan(0)
  })
  it('every workflow file is non-empty', () => {
    for (const f of files) expect(contents.get(f)!.length).toBeGreaterThan(50)
  })
})

describe('every `uses:` is pinned to a full 40-character commit SHA', () => {
  for (const f of files) {
    it(`${f}: no \`uses:\` references a mutable tag/branch`, () => {
      const src = contents.get(f)!
      const usesLines = [...src.matchAll(/^\s*uses:\s*(\S+)/gm)].map((m) => m[1]!)
      expect(usesLines.length).toBeGreaterThan(0) // sanity: this file really uses actions
      for (const usesLine of usesLines) {
        const atIndex = usesLine.lastIndexOf('@')
        expect(atIndex, `\`uses: ${usesLine}\` has no @ref at all`).toBeGreaterThan(-1)
        const ref = usesLine.slice(atIndex + 1)
        expect(ref, `\`uses: ${usesLine}\` is not pinned to a 40-char commit SHA`).toMatch(/^[0-9a-f]{40}$/)
      }
    })
    it(`${f}: every pinned SHA has a human-readable version comment`, () => {
      const src = contents.get(f)!
      const usesLines = src.match(/^\s*uses:.*$/gm) ?? []
      for (const line of usesLines) {
        expect(line, `${line.trim()} has no trailing "# vX.Y.Z"-style comment`).toMatch(/#\s*v\d/)
      }
    })
  }
})

describe('never `pull_request_target`', () => {
  for (const f of files) {
    it(`${f}: does not use pull_request_target anywhere (outside an explanatory comment)`, () => {
      expect(codeOnly(contents.get(f)!)).not.toMatch(/pull_request_target/)
    })
  }
})

describe('permissions are minimal: contents: read only, no write anywhere', () => {
  for (const f of files) {
    it(`${f}: declares a top-level permissions: contents: read block`, () => {
      const src = contents.get(f)!
      expect(src).toMatch(/^permissions:\s*\n\s*contents:\s*read\s*$/m)
    })
    it(`${f}: never grants any write permission`, () => {
      const src = contents.get(f)!
      expect(src).not.toMatch(/:\s*write\b/)
    })
  }
})

describe('every actions/checkout step disables credential persistence', () => {
  for (const f of files) {
    it(`${f}: every checkout step has persist-credentials: false`, () => {
      const steps = stepBlocks(contents.get(f)!).filter((s) => s.includes('uses: actions/checkout@'))
      expect(steps.length).toBeGreaterThan(0)
      for (const step of steps) {
        expect(step, `a checkout step in ${f} is missing persist-credentials: false`).toMatch(
          /persist-credentials:\s*false/,
        )
      }
    })
  }
})

describe('zero secrets referenced anywhere (jobs A/B/C all need none)', () => {
  // Etapa 12A.1 — cloudflare-pages.yml is the one deliberate exception:
  // a guarded, workflow_dispatch-only deploy job that genuinely needs
  // CLOUDFLARE_API_TOKEN/CLOUDFLARE_ACCOUNT_ID to ever do anything at
  // all. Its own dedicated structural suite
  // (scripts/ci/cloudflarePagesWorkflow.test.ts) enforces that only
  // those two named secrets are referenced, never a literal value — this
  // file's job is the invariant for every OTHER workflow, which still
  // needs zero secrets, unchanged.
  for (const f of files.filter((name) => name !== 'cloudflare-pages.yml')) {
    it(`${f}: never references secrets.*`, () => {
      expect(contents.get(f)!).not.toMatch(/secrets\./)
    })
  }
})

describe('zero remote-Supabase / deploy / migration-mutation commands', () => {
  const FORBIDDEN: Array<[RegExp, string]> = [
    [/--linked/, '--linked'],
    [/supabase[^\n]*\bdb push\b/, 'supabase db push'],
    [/functions deploy/, 'functions deploy'],
    [/migration repair/, 'migration repair'],
    [/supabase[^\n]*\bsecrets set\b/, 'supabase secrets set'],
    [/\bmoneiro-dev\b/, 'a literal reference to the real moneiro-dev project'],
    [/(?<!placeholder\.)\bsupabase\.co\b/, 'a non-placeholder *.supabase.co reference'],
  ]
  for (const f of files) {
    for (const [pattern, label] of FORBIDDEN) {
      it(`${f}: never contains ${label} (outside an explanatory comment or the guard's own detection pattern)`, () => {
        expect(codeOnly(contents.get(f)!)).not.toMatch(pattern)
      })
    }
  }
})

describe('the remote CAPTCHA-boundary suite is excluded, permanently, everywhere', () => {
  for (const f of files) {
    it(`${f}: never references captcha-remote-boundary or its opt-in env var (outside an explanatory comment or the guard's own detection pattern)`, () => {
      const src = codeOnly(contents.get(f)!)
      expect(src).not.toMatch(/captcha-remote-boundary/)
      expect(src).not.toMatch(/ALLOW_MONEIRO_DEV_REMOTE_CAPTCHA_TEST/)
    })
  }
})

describe('the Docker/Supabase workflow triggers only on workflow_dispatch', () => {
  it('supabase-local.yml has ONLY workflow_dispatch — no pull_request/push', () => {
    const src = contents.get('supabase-local.yml')
    expect(src, 'supabase-local.yml is missing').toBeTruthy()
    const onIndex = src!.indexOf('\non:')
    const jobsIndex = src!.indexOf('\njobs:')
    expect(onIndex).toBeGreaterThan(-1)
    expect(jobsIndex).toBeGreaterThan(onIndex)
    const onBlock = src!.slice(onIndex, jobsIndex)
    expect(onBlock).toMatch(/workflow_dispatch/)
    expect(onBlock).not.toMatch(/pull_request/)
    expect(onBlock).not.toMatch(/\bpush:/)
  })

  it('ci.yml and e2e.yml both DO trigger on pull_request and push to master (approved decisions)', () => {
    for (const f of ['ci.yml', 'e2e.yml']) {
      const src = contents.get(f)!
      const onIndex = src.indexOf('\non:')
      const jobsIndex = src.indexOf('\njobs:')
      const onBlock = src.slice(onIndex, jobsIndex)
      expect(onBlock, `${f} missing pull_request trigger`).toMatch(/pull_request/)
      expect(onBlock, `${f} missing push-to-master trigger`).toMatch(/push:\s*\n\s*branches:\s*\[master\]/)
    }
  })
})

describe('timeout and concurrency are present where required', () => {
  for (const f of files) {
    it(`${f}: every job declares timeout-minutes`, () => {
      const jobs = jobBlocks(contents.get(f)!)
      expect(jobs.length).toBeGreaterThan(0)
      for (const job of jobs) {
        expect(job, `a job in ${f} has no timeout-minutes`).toMatch(/timeout-minutes:\s*\d+/)
      }
    })
    it(`${f}: declares a workflow-level concurrency block with cancel-in-progress: true`, () => {
      const src = contents.get(f)!
      expect(src).toMatch(/^concurrency:\s*\n\s*group:.*\n\s*cancel-in-progress:\s*true/m)
    })
  }
})

describe('artifacts are failure-only, retention-limited, and path-allowlisted', () => {
  for (const f of files) {
    const uploadSteps = stepBlocks(contents.get(f)!).filter((s) => s.includes('uses: actions/upload-artifact@'))

    it(`${f}: every upload-artifact step runs only on failure`, () => {
      for (const step of uploadSteps) {
        expect(step, `an upload-artifact step in ${f} is not gated on failure()`).toMatch(/if:\s*failure\(\)/)
      }
    })

    it(`${f}: every upload-artifact step sets retention-days <= 7`, () => {
      for (const step of uploadSteps) {
        const m = /retention-days:\s*(\d+)/.exec(step)
        expect(m, `an upload-artifact step in ${f} has no retention-days`).toBeTruthy()
        expect(Number(m![1])).toBeLessThanOrEqual(7)
      }
    })

    it(`${f}: every upload-artifact \`path:\` is an explicit allowlist, never a wildcard root`, () => {
      for (const step of uploadSteps) {
        const lines = step.split('\n')
        const pathLineIdx = lines.findIndex((l) => /^\s*path:/.test(l))
        expect(pathLineIdx, `an upload-artifact step in ${f} has no path:`).toBeGreaterThan(-1)
        const pathLineIndent = lines[pathLineIdx]!.match(/^\s*/)![0]!.length
        const collected: string[] = []
        for (let i = pathLineIdx + 1; i < lines.length; i++) {
          const line = lines[i]!
          if (line.trim() === '') continue
          const indent = line.match(/^\s*/)![0]!.length
          if (indent <= pathLineIndent) break
          collected.push(line.trim())
        }
        expect(collected.length, `${f}'s upload-artifact path: block is empty`).toBeGreaterThan(0)
        for (const p of collected) {
          expect(p, `wildcard-root artifact path in ${f}: "${p}"`).not.toMatch(/^\.\/?$/)
          expect(p, `wildcard-root artifact path in ${f}: "${p}"`).not.toBe('**')
          expect(p, `wildcard-root artifact path in ${f}: "${p}"`).not.toBe('/')
        }
      }
    })
  }
})

describe('never a dependency-mutating npm command', () => {
  const FORBIDDEN = [/\bnpm install\b/, /\bnpm update\b/, /\bnpm audit fix\b/]
  for (const f of files) {
    for (const pattern of FORBIDDEN) {
      it(`${f}: never runs ${pattern} (outside an explanatory comment)`, () => {
        expect(codeOnly(contents.get(f)!)).not.toMatch(pattern)
      })
    }
    it(`${f}: dependency installation, if any, is npm ci only`, () => {
      const src = codeOnly(contents.get(f)!)
      const npmInstallLike = src.match(/\bnpm\s+(?:i|install|add)\b/g) ?? []
      expect(npmInstallLike).toEqual([])
    })
  }
})

describe('every `npm run <script>` referenced in a workflow is a real package.json script', () => {
  for (const f of files) {
    it(`${f}: every "npm run X" matches a real script key`, () => {
      const src = contents.get(f)!
      const runCalls = [...src.matchAll(/npm run ([a-zA-Z0-9:_-]+)/g)].map((m) => m[1]!)
      // e2e.yml legitimately has zero (it calls `npx playwright test`
      // directly) — an empty list is a correct pass for this check, not
      // a sign the regex found nothing it should have.
      for (const script of runCalls) {
        expect(packageJson.scripts, `"${script}" (referenced in ${f}) is not a real npm script`).toHaveProperty(
          script,
        )
      }
    })
  }
})

describe('the npm audit baseline script itself is wired correctly', () => {
  it('package.json declares test:security:audit-baseline', () => {
    expect(packageJson.scripts).toHaveProperty('test:security:audit-baseline')
  })
  it('ci.yml runs it', () => {
    expect(contents.get('ci.yml')).toMatch(/npm run test:security:audit-baseline/)
  })
})
