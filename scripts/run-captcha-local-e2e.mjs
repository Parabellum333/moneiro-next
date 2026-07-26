#!/usr/bin/env node
/**
 * Security Gate 5S.3b — orchestrates a REAL (non-mocked) end-to-end run of
 * Turnstile CAPTCHA against the local Supabase stack:
 *
 *   1. Backs up supabase/config.toml.
 *   2. Temporarily patches it to enable [auth.captcha] with the official
 *      Cloudflare Turnstile TEST secret key, passed only via an in-process
 *      environment variable (config.toml itself only ever contains the
 *      `env(...)` indirection — never a literal secret).
 *   3. Restarts the local Supabase containers so GoTrue picks up the change
 *      (config.toml's [auth] section is container-level config, only
 *      re-read on `supabase start` — `db reset --local` does not reload it).
 *   4. Runs the real Playwright suite (playwright.captcha-local.config.ts)
 *      against that stack, with a build that points at the REAL local
 *      Supabase URL/anon key (fetched dynamically, never hardcoded).
 *   5. ALWAYS restores config.toml and restarts the stack back to its
 *      normal (captcha-disabled) state, even on failure/interrupt, so every
 *      other local-Supabase-dependent test (auth-boundary, pgTAP) keeps
 *      working afterward.
 *
 * Prints no secret, token, or full `supabase status` output at any point.
 * Docker/Supabase CLI failures are fatal (exit 1) — this script never
 * silently downgrades to a skip.
 */

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const CONFIG_PATH = resolve(ROOT, 'supabase/config.toml')
const BACKUP_PATH = resolve(ROOT, 'supabase/config.toml.5s3b-backup')

// Cloudflare's OFFICIAL, publicly documented dummy keys for automated testing
// only — never real credentials, never valid for real protection, never used
// against moneiro-dev or any remote project.
// https://developers.cloudflare.com/turnstile/troubleshooting/testing/
const TEST_SITE_KEY = '1x00000000000000000000AA' // "Always passes" (visible widget)
const TEST_SECRET_KEY = '1x0000000000000000000000000000000AA' // "Always passes validation"

const COMMENTED_CAPTCHA_BLOCK =
  '# Configure one of the supported captcha providers: `hcaptcha`, `turnstile`.\n' +
  '# [auth.captcha]\n' +
  '# enabled = true\n' +
  '# provider = "hcaptcha"\n' +
  '# secret = ""'

const ENABLED_CAPTCHA_BLOCK =
  '# Configure one of the supported captcha providers: `hcaptcha`, `turnstile`.\n' +
  '[auth.captcha]\n' +
  'enabled = true\n' +
  'provider = "turnstile"\n' +
  'secret = "env(SUPABASE_AUTH_CAPTCHA_SECRET)"'

// playwright.captcha-local.config.ts serves the app on this port, under the
// hostname `localhost` (matching its own baseURL exactly — Vite's preview
// server binding does not reliably accept both `localhost` and the literal
// `127.0.0.1` interchangeably, so this must match). GoTrue's admin
// generateLink() (used by the ResetPasswordPage regression test) bakes its
// redirect target from site_url/additional_redirect_urls at link-creation
// time — the app must actually be reachable there for the real recovery-link
// redirect chain to complete, so this is patched too (same backup/restore).
const TEST_APP_URL = 'http://localhost:4175'
const ORIGINAL_SITE_URL_LINE = 'site_url = "http://127.0.0.1:3000"'
const PATCHED_SITE_URL_LINE = `site_url = "${TEST_APP_URL}"`
const ORIGINAL_REDIRECT_URLS_LINE = 'additional_redirect_urls = ["https://127.0.0.1:3000"]'
const PATCHED_REDIRECT_URLS_LINE = `additional_redirect_urls = ["${TEST_APP_URL}"]`

function fail(message) {
  console.error(`\n[captcha-local-e2e] FATAL: ${message}\n`)
  process.exitCode = 1
  throw new Error(message)
}

/** Runs a Supabase CLI command with fully suppressed output (no secrets ever printed). */
function runSupabaseSilently(args, label) {
  console.log(`[captcha-local-e2e] running: npx supabase ${args.join(' ')}`)
  const res = spawnSync('npx', ['supabase', ...args], {
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    env: process.env,
  })
  if (res.status !== 0) {
    // Deliberately do not print res.stdout/res.stderr in full — they may
    // contain local credentials (status dumps, connection strings).
    console.error(`[captcha-local-e2e] ${label} failed (exit ${res.status}).`)
    return false
  }
  console.log(`[captcha-local-e2e] ${label}: ok`)
  return true
}

function getLocalStatus() {
  const res = spawnSync('npx', ['supabase', 'status', '-o', 'json'], {
    shell: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    encoding: 'utf8',
  })
  if (res.status !== 0) fail('could not read local Supabase status (is `supabase start` running?)')
  let parsed
  try {
    parsed = JSON.parse(res.stdout)
  } catch {
    fail('local Supabase status was not valid JSON')
  }
  return parsed
}

function assertLocalUrl(url) {
  const host = new URL(url).hostname
  const allowed = host === 'localhost' || host === '127.0.0.1' || host === '::1'
  if (!allowed) fail(`refusing to continue: Supabase URL host "${host}" is not local`)
}

let restored = false
function restore() {
  if (restored) return
  restored = true
  console.log('[captcha-local-e2e] restoring supabase/config.toml and restarting the local stack...')
  try {
    if (existsSync(BACKUP_PATH)) {
      copyFileSync(BACKUP_PATH, CONFIG_PATH)
      unlinkSync(BACKUP_PATH)
    }
    runSupabaseSilently(['stop'], 'stop (restore)')
    runSupabaseSilently(['start'], 'start (restore)')
    console.log('[captcha-local-e2e] restore complete — local CAPTCHA disabled again.')
  } catch (e) {
    console.error('[captcha-local-e2e] WARNING: restore did not complete cleanly:', e.message)
  }
}

process.on('SIGINT', () => {
  restore()
  process.exit(130)
})
process.on('SIGTERM', () => {
  restore()
  process.exit(143)
})

function main() {
  const docker = spawnSync('docker', ['info'], { shell: true, stdio: 'ignore' })
  if (docker.status !== 0) {
    fail('Docker is not running. This suite requires the real local Supabase stack — it must not silently skip.')
  }

  const cliCheck = spawnSync('npx', ['supabase', '--version'], { shell: true, stdio: 'ignore', encoding: 'utf8' })
  if (cliCheck.status !== 0) fail('Supabase CLI is not available (npx supabase --version failed).')

  if (!existsSync(CONFIG_PATH)) fail('supabase/config.toml not found')
  const original = readFileSync(CONFIG_PATH, 'utf8')
  if (!original.includes(COMMENTED_CAPTCHA_BLOCK)) {
    fail('supabase/config.toml does not contain the expected commented [auth.captcha] block — refusing to patch blindly')
  }
  if (!original.includes(ORIGINAL_SITE_URL_LINE) || !original.includes(ORIGINAL_REDIRECT_URLS_LINE)) {
    fail('supabase/config.toml does not contain the expected site_url/additional_redirect_urls lines — refusing to patch blindly')
  }
  copyFileSync(CONFIG_PATH, BACKUP_PATH)

  try {
    let patched = original.replace(COMMENTED_CAPTCHA_BLOCK, ENABLED_CAPTCHA_BLOCK)
    patched = patched.replace(ORIGINAL_SITE_URL_LINE, PATCHED_SITE_URL_LINE)
    patched = patched.replace(ORIGINAL_REDIRECT_URLS_LINE, PATCHED_REDIRECT_URLS_LINE)
    writeFileSync(CONFIG_PATH, patched)
    console.log(
      '[captcha-local-e2e] patched supabase/config.toml: [auth.captcha] enabled=true provider=turnstile ' +
        `(secret via env indirection), site_url/additional_redirect_urls -> ${TEST_APP_URL}`,
    )

    const childEnv = { ...process.env, SUPABASE_AUTH_CAPTCHA_SECRET: TEST_SECRET_KEY }

    console.log('[captcha-local-e2e] restarting the local stack to apply the CAPTCHA config...')
    if (!runSupabaseSilently.call(null, ['stop'], 'stop')) fail('supabase stop failed')
    const startRes = spawnSync('npx', ['supabase', 'start'], {
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      env: childEnv,
    })
    if (startRes.status !== 0) fail('supabase start failed after patching config.toml')
    console.log('[captcha-local-e2e] local stack restarted with CAPTCHA enabled.')

    const status = getLocalStatus()
    const apiUrl = status.API_URL
    const anonKey = status.ANON_KEY ?? status.PUBLISHABLE_KEY
    const serviceRoleKey = status.SERVICE_ROLE_KEY
    const mailpitUrl = status.MAILPIT_URL ?? status.INBUCKET_URL
    if (!apiUrl || !anonKey || !serviceRoleKey || !mailpitUrl) fail('local Supabase status is missing required fields')
    assertLocalUrl(apiUrl)
    assertLocalUrl(mailpitUrl)

    console.log('[captcha-local-e2e] running the real Playwright suite (playwright.captcha-local.config.ts)...')
    const testEnv = {
      ...process.env,
      VITE_SUPABASE_URL: apiUrl,
      VITE_SUPABASE_PUBLISHABLE_KEY: anonKey,
      VITE_CAPTCHA_ENABLED: 'true',
      VITE_TURNSTILE_SITE_KEY: TEST_SITE_KEY,
      VITE_E2E: 'true',
      // Node-side only (Playwright test-runner process) — never reaches the
      // browser page or the built app bundle.
      E2E_LOCAL_SERVICE_ROLE_KEY: serviceRoleKey,
      // Mailpit is not a secret (it's the local dev mail-capture UI/API) —
      // used by the ResetPasswordPage regression test to read the real reset
      // email without ever sending anything externally.
      E2E_LOCAL_MAILPIT_URL: mailpitUrl,
    }
    const extraArgs = process.argv.slice(2)
    const testRes = spawnSync(
      'npx',
      ['playwright', 'test', '--config', 'playwright.captcha-local.config.ts', ...extraArgs],
      { shell: true, stdio: 'inherit', env: testEnv, cwd: ROOT },
    )
    process.exitCode = testRes.status ?? 1
  } finally {
    restore()
  }
}

main()
