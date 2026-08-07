import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  checkWorkflowsSafety,
  extractRunCommandText,
  FORBIDDEN_SUPABASE_PATTERNS,
  stripShellComments,
} from './checkSupabaseWorkflowSafety.mjs'

/**
 * Etapa 10C.1 — regression coverage for the O-1 fix: the previous inline
 * shell guard in supabase-local.yml grepped raw workflow text for a
 * `FORBIDDEN` pattern that contained its own forbidden substrings as
 * literal data, so it matched its own pattern-definition line and always
 * failed. These tests exercise the REAL extraction/matching logic this
 * script and the CI step both run — not a second, independently
 * maintained list of regexes — so a future change to the real logic that
 * reintroduces self-matching or a missed command fails here.
 */

const SCRIPT_PATH = resolve(fileURLToPath(new URL('.', import.meta.url)), 'checkSupabaseWorkflowSafety.mjs')
const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..')

function runCli(workflowsDir?: string): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync('node', workflowsDir ? [SCRIPT_PATH, workflowsDir] : [SCRIPT_PATH], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    })
    return { status: 0, stdout, stderr: '' }
  } catch (err) {
    const e = err as { status: number; stdout: string; stderr: string }
    return { status: e.status, stdout: e.stdout, stderr: e.stderr }
  }
}

function withFixtureWorkflow(yamlSource: string, run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'supabase-workflow-safety-fixture-'))
  try {
    writeFileSync(join(dir, 'fixture.yml'), yamlSource, 'utf8')
    run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('checkWorkflowsSafety against the real repository', () => {
  it('the real, fixed .github/workflows/supabase-local.yml passes (exit 0 via the pure function)', () => {
    const result = checkWorkflowsSafety()
    expect(result.files).toContain('supabase-local.yml')
    expect(result.violations).toEqual([])
    expect(result.ok).toBe(true)
  })

  it('exit code 0 for the real repository via the actual CLI entrypoint', () => {
    const { status, stdout } = runCli()
    expect(status).toBe(0)
    expect(stdout).toMatch(/OK/)
  })
})

describe('extraction ignores comments and non-executable text', () => {
  it('a shell comment inside a run: block that names forbidden commands is not a false positive', () => {
    const runText = extractRunCommandText(
      [
        'jobs:',
        '  x:',
        '    steps:',
        '      - name: demo',
        '        run: |',
        '          # never run supabase db push or functions deploy or migration repair here',
        '          # secrets set must never appear either, nor --linked',
        '          npx supabase start',
        '',
      ].join('\n'),
    )
    const cleaned = stripShellComments(runText)
    for (const [pattern] of FORBIDDEN_SUPABASE_PATTERNS) {
      expect(cleaned).not.toMatch(pattern)
    }
  })

  it('a YAML comment above a run: field (outside the run: block) is never scanned at all', () => {
    const runText = extractRunCommandText(
      [
        '# This step must never run supabase db push, functions deploy,',
        '# migration repair, secrets set, or anything --linked.',
        'jobs:',
        '  x:',
        '    steps:',
        '      - name: demo',
        '        run: npx supabase start',
        '',
      ].join('\n'),
    )
    expect(runText.trim()).toBe('npx supabase start')
  })

  it("a pattern-definition line holding the forbidden substrings as literal DATA (this repo's old bug shape) is a false positive ONLY if left uncommented — the fix is that no such line exists in run: content anymore", () => {
    // Reproduces the exact shape of the old, broken FORBIDDEN='...' line.
    // Demonstrating it here (rather than asserting the old bug is
    // impossible) is the point: pattern DATA inside executable run:
    // content will always look identical to a real invocation, which is
    // exactly why the fix removes that data from workflow YAML entirely
    // instead of trying to filter it out.
    const brokenStyleSource = [
      'jobs:',
      '  x:',
      '    steps:',
      '      - name: demo',
      '        run: |',
      "          FORBIDDEN='(--linked|db push|functions deploy|migration repair|secrets set)'",
      '',
    ].join('\n')
    const cleaned = stripShellComments(extractRunCommandText(brokenStyleSource))
    const matched = FORBIDDEN_SUPABASE_PATTERNS.filter(([pattern]) => pattern.test(cleaned))
    expect(matched.length).toBeGreaterThan(0)

    // The actual fix: the real supabase-local.yml's guard step no longer
    // contains any such data line — it only invokes this script.
    const realGuardStep = checkWorkflowsSafety()
    expect(realGuardStep.violations).toEqual([])
  })
})

describe('real dangerous commands are rejected', () => {
  it('supabase db push --linked is rejected', () => {
    withFixtureWorkflow(
      ['jobs:', '  x:', '    steps:', '      - name: bad', '        run: npx supabase db push --linked', ''].join(
        '\n',
      ),
      (dir) => {
        const result = checkWorkflowsSafety(dir)
        expect(result.ok).toBe(false)
        expect(result.violations.map((v) => v.label)).toEqual(expect.arrayContaining(['--linked', 'supabase db push']))
      },
    )
  })

  it('supabase functions deploy is rejected', () => {
    withFixtureWorkflow(
      ['jobs:', '  x:', '    steps:', '      - name: bad', '        run: npx supabase functions deploy my-fn', ''].join(
        '\n',
      ),
      (dir) => {
        const result = checkWorkflowsSafety(dir)
        expect(result.ok).toBe(false)
        expect(result.violations.map((v) => v.label)).toContain('functions deploy')
      },
    )
  })

  it('supabase migration repair is rejected', () => {
    withFixtureWorkflow(
      ['jobs:', '  x:', '    steps:', '      - name: bad', '        run: npx supabase migration repair', ''].join('\n'),
      (dir) => {
        const result = checkWorkflowsSafety(dir)
        expect(result.ok).toBe(false)
        expect(result.violations.map((v) => v.label)).toContain('migration repair')
      },
    )
  })

  it('supabase secrets set is rejected', () => {
    withFixtureWorkflow(
      ['jobs:', '  x:', '    steps:', '      - name: bad', '        run: npx supabase secrets set FOO=bar', ''].join(
        '\n',
      ),
      (dir) => {
        const result = checkWorkflowsSafety(dir)
        expect(result.ok).toBe(false)
        expect(result.violations.map((v) => v.label)).toContain('supabase secrets set')
      },
    )
  })

  it('bare supabase link is rejected', () => {
    withFixtureWorkflow(
      ['jobs:', '  x:', '    steps:', '      - name: bad', '        run: npx supabase link --project-ref abc', ''].join(
        '\n',
      ),
      (dir) => {
        const result = checkWorkflowsSafety(dir)
        expect(result.ok).toBe(false)
        expect(result.violations.map((v) => v.label)).toContain('supabase link')
      },
    )
  })

  it('exit code 1 for a synthetic dangerous fixture, via the actual CLI entrypoint', () => {
    withFixtureWorkflow(
      ['jobs:', '  x:', '    steps:', '      - name: bad', '        run: npx supabase db push --linked', ''].join(
        '\n',
      ),
      (dir) => {
        const { status, stderr } = runCli(dir)
        expect(status).toBe(1)
        expect(stderr).toMatch(/FATAL/)
      },
    )
  })
})

describe('local-only commands are allowed', () => {
  it('supabase start is allowed', () => {
    withFixtureWorkflow(
      ['jobs:', '  x:', '    steps:', '      - name: good', '        run: npx supabase start', ''].join('\n'),
      (dir) => {
        const result = checkWorkflowsSafety(dir)
        expect(result.ok).toBe(true)
      },
    )
  })

  it('supabase test db is allowed', () => {
    withFixtureWorkflow(
      ['jobs:', '  x:', '    steps:', '      - name: good', '        run: npx supabase test db', ''].join('\n'),
      (dir) => {
        const result = checkWorkflowsSafety(dir)
        expect(result.ok).toBe(true)
      },
    )
  })

  it('supabase stop --no-backup is allowed', () => {
    withFixtureWorkflow(
      ['jobs:', '  x:', '    steps:', '      - name: good', '        run: npx supabase stop --no-backup', ''].join(
        '\n',
      ),
      (dir) => {
        const result = checkWorkflowsSafety(dir)
        expect(result.ok).toBe(true)
      },
    )
  })
})
