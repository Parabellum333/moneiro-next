import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 12A.1 — dedicated structural guard for
 * `.github/workflows/cloudflare-pages.yml`, on top of (never instead of)
 * the universal invariants scripts/ci/workflowSecurity.test.ts already
 * enforces across every workflow file (action pinning, `contents: read`
 * only, no `pull_request_target`, `npm ci` only, timeout/concurrency,
 * etc.). This file checks the policy specific to a *deploy* workflow:
 * manual-only trigger, the guard sequence, and the absence of anything
 * this etapa explicitly does not authorize (DNS, Supabase deploy, a real
 * Sentry event, Lemon Squeezy, CSP edits). Regex/line-based static
 * analysis over the raw YAML text, matching this repo's own established
 * convention (see workflowSecurity.test.ts's own doc comment for why: no
 * new real-YAML-parser dependency, and every workflow here is
 * hand-authored with consistent, predictable formatting).
 */

const WORKFLOW_PATH = resolve(process.cwd(), '.github/workflows/cloudflare-pages.yml')
const src = readFileSync(WORKFLOW_PATH, 'utf8')

/** The `on:` ... up to (not including) `permissions:`. */
const onBlock = src.slice(src.indexOf('\non:'), src.indexOf('\npermissions:'))

/** The single `deploy:` job block, from `jobs:` to end of file. */
const jobsIndex = src.indexOf('\njobs:')
const jobBlock = src.slice(jobsIndex)

describe('trigger: workflow_dispatch only, can never run automatically', () => {
  it('declares workflow_dispatch', () => {
    expect(onBlock).toMatch(/workflow_dispatch:/)
  })
  it('declares no push trigger', () => {
    expect(onBlock).not.toMatch(/\n\s*push:/)
  })
  it('declares no pull_request trigger', () => {
    expect(onBlock).not.toMatch(/\n\s*pull_request:/)
  })
  it('declares no schedule trigger', () => {
    expect(onBlock).not.toMatch(/\n\s*schedule:/)
  })
  it('declares no workflow_run trigger', () => {
    expect(onBlock).not.toMatch(/\n\s*workflow_run:/)
  })
})

describe('required workflow_dispatch inputs', () => {
  it('declares a required "confirm" input', () => {
    expect(onBlock).toMatch(/confirm:\s*\n(\s*description:.*\n)?\s*required:\s*true/)
  })
  it('declares a required "sha" input', () => {
    expect(onBlock).toMatch(/sha:\s*\n(\s*description:.*\n)?\s*required:\s*true/)
  })
})

describe('branch guard', () => {
  it('the job is gated on refs/heads/master', () => {
    expect(jobBlock).toMatch(/if:\s*github\.ref\s*==\s*'refs\/heads\/master'/)
  })
})

describe('guard steps are present and precede the deploy step', () => {
  const confirmIdx = jobBlock.indexOf('Guard — confirmation phrase')
  const branchIdx = jobBlock.indexOf('Guard — branch is really refs/heads/master')
  const shaIdx = jobBlock.indexOf('sha input matches')
  const configIdx = jobBlock.indexOf('Guard — required production configuration')
  const buildOutputIdx = jobBlock.indexOf('Guard — build output exists')
  const deployIdx = jobBlock.indexOf('cloudflare/wrangler-action@')

  it('every guard step exists', () => {
    for (const idx of [confirmIdx, branchIdx, shaIdx, configIdx, buildOutputIdx]) {
      expect(idx).toBeGreaterThan(-1)
    }
  })
  it('the deploy step (wrangler-action) exists exactly once', () => {
    expect(deployIdx).toBeGreaterThan(-1)
    expect(jobBlock.indexOf('cloudflare/wrangler-action@', deployIdx + 1)).toBe(-1)
  })
  it('every guard step appears strictly before the deploy step', () => {
    for (const idx of [confirmIdx, branchIdx, shaIdx, configIdx, buildOutputIdx]) {
      expect(idx).toBeLessThan(deployIdx)
    }
  })
})

describe('GitHub Environment', () => {
  it('the job targets the "production" environment', () => {
    expect(jobBlock).toMatch(/\n\s*environment:\s*production\s*\n/)
  })
})

describe('permissions stay minimal — no deployments: write, no elevated scope', () => {
  it('declares contents: read at the top level', () => {
    expect(src).toMatch(/^permissions:\s*\n\s*contents:\s*read\s*$/m)
  })
  it('never grants the GitHub Deployments write scope', () => {
    expect(src).not.toMatch(/deployments:\s*write/)
  })
  it('never passes a gitHubToken input to the deploy action', () => {
    expect(jobBlock).not.toMatch(/gitHubToken:/)
  })
})

describe('Wrangler is pinned to an exact version, never latest or a floating range', () => {
  it('wranglerVersion is an exact X.Y.Z, quoted as a literal', () => {
    const m = /wranglerVersion:\s*'([^']+)'/.exec(jobBlock)
    expect(m, 'wranglerVersion input not found').toBeTruthy()
    expect(m![1]).toMatch(/^\d+\.\d+\.\d+$/)
  })
  it('never uses the literal "latest"', () => {
    expect(jobBlock).not.toMatch(/wranglerVersion:\s*'?latest'?/)
  })
})

describe('zero continue-on-error anywhere in this file', () => {
  it('never contains continue-on-error', () => {
    expect(src).not.toMatch(/continue-on-error/)
  })
})

describe('secrets and variables referenced only by name, never a literal value', () => {
  it('every Cloudflare credential is a secrets.* reference', () => {
    expect(jobBlock).toMatch(/secrets\.CLOUDFLARE_API_TOKEN/)
    expect(jobBlock).toMatch(/secrets\.CLOUDFLARE_ACCOUNT_ID/)
  })
  it('the project name is a repository/environment variable, never a secret or a literal', () => {
    expect(jobBlock).toMatch(/vars\.CLOUDFLARE_PAGES_PROJECT_NAME/)
    expect(jobBlock).not.toMatch(/secrets\.CLOUDFLARE_PAGES_PROJECT_NAME/)
  })
  it('the deploy step\'s apiToken/accountId inputs are expressions, never a literal value', () => {
    const deployStepIdx = jobBlock.indexOf('cloudflare/wrangler-action@')
    const withBlock = jobBlock.slice(deployStepIdx, jobBlock.indexOf('\n\n', deployStepIdx) === -1 ? undefined : jobBlock.indexOf('\n\n', deployStepIdx))
    const apiTokenLine = /apiToken:\s*(.+)/.exec(withBlock)
    const accountIdLine = /accountId:\s*(.+)/.exec(withBlock)
    expect(apiTokenLine, 'apiToken input not found').toBeTruthy()
    expect(accountIdLine, 'accountId input not found').toBeTruthy()
    expect(apiTokenLine![1]).toMatch(/^\$\{\{\s*secrets\.CLOUDFLARE_API_TOKEN\s*\}\}$/)
    expect(accountIdLine![1]).toMatch(/^\$\{\{\s*secrets\.CLOUDFLARE_ACCOUNT_ID\s*\}\}$/)
  })
})

describe('build output directory is exactly dist', () => {
  it('the wrangler command deploys the dist directory', () => {
    expect(jobBlock).toMatch(/command:\s*pages deploy dist --project-name=/)
  })
  it('the build-output guard checks dist/index.html', () => {
    expect(jobBlock).toMatch(/dist\/index\.html/)
  })
})

describe('CSP / public/_headers is never touched by this workflow', () => {
  it('never references public/_headers', () => {
    expect(src).not.toMatch(/public\/_headers/)
  })
})

describe('no Pages Functions configuration', () => {
  it('never passes a --functions flag or references a functions directory', () => {
    expect(src).not.toMatch(/--functions/)
    expect(src).not.toMatch(/\bfunctions\/\S/)
  })
})

describe('out-of-scope systems are entirely absent from this workflow', () => {
  const FORBIDDEN: Array<[RegExp, string]> = [
    [/\bsupabase\b/i, 'any Supabase reference'],
    [/\bdns\b/i, 'any DNS reference'],
    [/nameserver/i, 'nameserver changes'],
    [/sentry-cli/i, 'Sentry CLI'],
    [/SENTRY_AUTH_TOKEN/, 'a Sentry auth token'],
    [/captureException|Sentry\.init/i, 'sending a real Sentry event'],
    [/lemon\s*-?squeezy/i, 'Lemon Squeezy'],
    [/wrangler pages project create/i, 'Cloudflare project creation'],
  ]
  for (const [pattern, label] of FORBIDDEN) {
    it(`never references ${label}`, () => {
      expect(src).not.toMatch(pattern)
    })
  }
})

describe('dependency installation is npm ci only, matching repo-wide policy', () => {
  it('never runs npm install/update/audit fix', () => {
    expect(src).not.toMatch(/\bnpm install\b/)
    expect(src).not.toMatch(/\bnpm update\b/)
    expect(src).not.toMatch(/\bnpm audit fix\b/)
  })
})
