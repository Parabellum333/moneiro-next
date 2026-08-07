#!/usr/bin/env node
/**
 * Etapa 10C.1 (O-1 fix) — the executable pre-flight gate for
 * supabase-local.yml: refuses to let that job touch Docker/local
 * Supabase if any workflow file in this repo contains a forbidden
 * remote/deploy Supabase command.
 *
 * The previous version of this gate was an inline shell step in
 * supabase-local.yml itself: it defined a `FORBIDDEN` regex containing
 * the literal substrings it searched for (`db push`, `functions deploy`,
 * `migration repair`, `secrets set`, `--linked`) and then grepped the
 * raw text of every workflow file, including its own file. That
 * `FORBIDDEN='...'` assignment line — and this file's own explanatory
 * comments — always matched the very pattern they defined, so the step
 * failed unconditionally regardless of whether a real dangerous command
 * existed anywhere. Moving the policy into this separate script fixes
 * that structurally: this file is never itself a
 * `.github/workflows/*.yml` file, so `listWorkflowFiles` never reads it,
 * and only genuine `run:` shell content — never YAML/shell comments or
 * this script's own source — is ever scanned.
 *
 * Scope: only the workflow-YAML-level Supabase remote/deploy command ban
 * already established as CI policy (see scripts/ci/workflowSecurity.test.ts
 * for the broader, whole-file structural check this deliberately
 * duplicates as a fast, redundant first line of defense specific to this
 * one Docker-capable job). This script scans only YAML `run:` fields —
 * deliberately not a full YAML parse: no new dependency, matching this
 * repo's established regex/line-based convention for workflow-file
 * static analysis (see workflowSecurity.test.ts's own doc comment). Per
 * that same file's documented lesson, block extraction below is a fixed
 * linear scan, never a nested-quantifier regex — a
 * `(?:[ \t]+.*\n?)*`-shaped pattern is a confirmed ReDoS in this exact
 * context (it hung workflowSecurity.test.ts for over a minute before
 * being rewritten as a linear scan).
 *
 * No network, no secrets, no new dependency. Exit 0: every workflow file
 * is safe. Exit 1: a forbidden command was found — the message names
 * only the offending file and pattern label, never file content, so it
 * cannot leak a secret even in principle.
 *
 * Usage: node scripts/ci/checkSupabaseWorkflowSafety.mjs
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_WORKFLOWS_DIR = resolve(__dirname, '../../.github/workflows')

// The canonical list of forbidden Supabase remote/deploy commands for
// this repo's local-only CI policy. Matched only against actual `run:`
// shell content (see extractRunCommandText), never raw file text — so
// this list is free to name the commands it forbids without ever
// matching itself. `--linked` and the two `[^\n]*`-joined patterns are
// intentionally identical to workflowSecurity.test.ts's own equivalent
// entries (single source of truth for those specific patterns).
export const FORBIDDEN_SUPABASE_PATTERNS = [
  [/--linked\b/, '--linked'],
  [/\bsupabase\s+link\b/, 'supabase link'],
  [/\bsupabase\b[^\n]*\bdb push\b/, 'supabase db push'],
  [/\bfunctions deploy\b/, 'functions deploy'],
  [/\bmigration repair\b/, 'migration repair'],
  [/\bsupabase\b[^\n]*\bsecrets set\b/, 'supabase secrets set'],
]

export function listWorkflowFiles(workflowsDir) {
  let entries
  try {
    entries = readdirSync(workflowsDir)
  } catch {
    return []
  }
  return entries.filter((f) => f.endsWith('.yml') || f.endsWith('.yaml')).sort()
}

/**
 * Extracts the concatenated text of every `run:` field's shell content
 * from a workflow file's raw source, via a single linear scan (no
 * nested-quantifier regex — see the ReDoS note above). Handles both an
 * inline `run: <command>` and a block-scalar `run: |` / `run: >`
 * followed by more-indented lines.
 */
export function extractRunCommandText(yamlSource) {
  const lines = yamlSource.split('\n')
  const blocks = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const match = /^(\s*)run:(.*)$/.exec(line)
    if (!match) continue
    const indent = match[1].length
    const rest = match[2].trim()
    if (rest !== '' && !/^[|>][+-]?$/.test(rest)) {
      // Inline command on the same line as `run:`.
      blocks.push(rest)
      continue
    }
    // Block scalar: collect every subsequent line more indented than
    // `run:` itself; blank lines never end the block.
    const collected = []
    let j = i + 1
    for (; j < lines.length; j++) {
      const current = lines[j]
      if (current.trim() === '') {
        collected.push(current)
        continue
      }
      const currentIndent = /^(\s*)/.exec(current)[1].length
      if (currentIndent <= indent) break
      collected.push(current)
    }
    blocks.push(collected.join('\n'))
    i = j - 1
  }
  return blocks.join('\n')
}

/** Shell comment lines (trimmed line starts with `#`) are never
 *  executable — strip them before pattern matching so explanatory prose
 *  inside a `run:` block can freely name the commands it forbids. */
export function stripShellComments(shellText) {
  return shellText
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n')
}

/**
 * Checks every workflow file in `workflowsDir` for a forbidden Supabase
 * remote/deploy command inside its actual `run:` shell content.
 */
export function checkWorkflowsSafety(workflowsDir = DEFAULT_WORKFLOWS_DIR) {
  const files = listWorkflowFiles(workflowsDir)
  const violations = []
  for (const file of files) {
    const source = readFileSync(resolve(workflowsDir, file), 'utf8')
    const runText = stripShellComments(extractRunCommandText(source))
    for (const [pattern, label] of FORBIDDEN_SUPABASE_PATTERNS) {
      if (pattern.test(runText)) {
        violations.push({ file, label })
      }
    }
  }
  return { ok: violations.length === 0, violations, files }
}

function main() {
  // Optional override (used only by this script's own regression tests
  // to point at a synthetic fixture directory) — with no argument, the
  // real `.github/workflows` in this repo is always what gets checked.
  const overrideDir = process.argv[2]
  const workflowsDir = overrideDir ? resolve(overrideDir) : DEFAULT_WORKFLOWS_DIR
  const result = checkWorkflowsSafety(workflowsDir)
  if (result.files.length === 0) {
    console.error('[supabase-workflow-safety] FATAL: no workflow files found to check.')
    process.exit(1)
  }
  if (!result.ok) {
    console.error('[supabase-workflow-safety] FATAL: a forbidden remote/deploy Supabase command was found:')
    for (const v of result.violations) {
      console.error(`  - ${v.file}: matches forbidden pattern "${v.label}"`)
    }
    process.exit(1)
  }
  console.log(
    `[supabase-workflow-safety] OK — ${result.files.length} workflow file(s) checked, no forbidden remote/deploy Supabase command found.`,
  )
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main()
}
