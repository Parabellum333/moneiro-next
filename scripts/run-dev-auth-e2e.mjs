#!/usr/bin/env node
/**
 * Hotfix regression (post-login Suspense crash) + Security Gate 5S.4c.2a
 * (recovery-session lifecycle) — runs playwright.dev-auth.config.ts against
 * the real local Supabase stack, with the real local API URL/anon/
 * service-role/Mailpit URL supplied dynamically (never hardcoded). Never
 * touches CAPTCHA or any remote project.
 *
 * The 5S.4c.2a suite in e2e-dev-auth/authTransition.spec.ts follows real
 * password-reset emails (via Mailpit) through to a real recovery session at
 * this app's own dev-auth port (5183). Supabase's local Auth config only
 * allows redirects to origins in `additional_redirect_urls`
 * (supabase/config.toml), which does not include 5183 by default — so, like
 * scripts/run-captcha-local-e2e.mjs already does for its own port, this
 * script temporarily adds `http://localhost:5183/**` to that list, restarts
 * the local stack so GoTrue picks it up, runs the suite, then ALWAYS restores
 * config.toml and restarts back to the original state — even on failure or
 * interrupt — so every other local-Supabase-dependent suite (auth-boundary,
 * captcha-local, pgTAP) keeps working afterward. This also gives the suite's
 * two real `forgot-password` emails a fresh `email_sent` rate-limit window.
 */

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const CONFIG_PATH = resolve(ROOT, 'supabase/config.toml')
const BACKUP_PATH = resolve(ROOT, 'supabase/config.toml.5s4c2a-backup')

const ORIGINAL_REDIRECT_URLS_LINE = 'additional_redirect_urls = ["https://127.0.0.1:3000"]'
const PATCHED_REDIRECT_URLS_LINE =
  'additional_redirect_urls = ["https://127.0.0.1:3000", "http://localhost:5183/**"]'

function fail(message) {
  console.error(`\n[dev-auth-e2e] FATAL: ${message}\n`)
  process.exitCode = 1
  throw new Error(message)
}

function runSupabaseSilently(args, label) {
  console.log(`[dev-auth-e2e] running: npx supabase ${args.join(' ')}`)
  const res = spawnSync('npx', ['supabase', ...args], {
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    env: process.env,
  })
  if (res.status !== 0) {
    // Deliberately do not print res.stdout/res.stderr in full — they may
    // contain local credentials (status dumps, connection strings).
    console.error(`[dev-auth-e2e] ${label} failed (exit ${res.status}).`)
    return false
  }
  console.log(`[dev-auth-e2e] ${label}: ok`)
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
  console.log('[dev-auth-e2e] restoring supabase/config.toml and restarting the local stack...')
  try {
    if (existsSync(BACKUP_PATH)) {
      copyFileSync(BACKUP_PATH, CONFIG_PATH)
      unlinkSync(BACKUP_PATH)
    }
    runSupabaseSilently(['stop'], 'stop (restore)')
    runSupabaseSilently(['start'], 'start (restore)')
    console.log('[dev-auth-e2e] restore complete.')
  } catch (e) {
    console.error('[dev-auth-e2e] WARNING: restore did not complete cleanly:', e.message)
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
  const cliCheck = spawnSync('npx', ['supabase', '--version'], { shell: true, stdio: 'ignore', encoding: 'utf8' })
  if (cliCheck.status !== 0) fail('Supabase CLI is not available (npx supabase --version failed).')

  if (!existsSync(CONFIG_PATH)) fail('supabase/config.toml not found')
  const original = readFileSync(CONFIG_PATH, 'utf8')
  if (!original.includes(ORIGINAL_REDIRECT_URLS_LINE)) {
    fail('supabase/config.toml does not contain the expected additional_redirect_urls line — refusing to patch blindly')
  }
  copyFileSync(CONFIG_PATH, BACKUP_PATH)

  try {
    const patched = original.replace(ORIGINAL_REDIRECT_URLS_LINE, PATCHED_REDIRECT_URLS_LINE)
    writeFileSync(CONFIG_PATH, patched)
    console.log('[dev-auth-e2e] patched supabase/config.toml: additional_redirect_urls -> +http://localhost:5183/**')

    console.log('[dev-auth-e2e] restarting the local stack to apply the redirect-URL config...')
    if (!runSupabaseSilently(['stop'], 'stop')) fail('supabase stop failed')
    if (!runSupabaseSilently(['start'], 'start')) fail('supabase start failed after patching config.toml')

    const status = getLocalStatus()
    const apiUrl = status.API_URL
    const anonKey = status.ANON_KEY ?? status.PUBLISHABLE_KEY
    const serviceRoleKey = status.SERVICE_ROLE_KEY
    // Mailpit (local dev mail capture — not a secret) lets the recovery-session
    // lifecycle suite (5S.4c.2a) read a real password-reset email without ever
    // sending anything externally. It runs regardless of the CAPTCHA toggle.
    const mailpitUrl = status.MAILPIT_URL ?? status.INBUCKET_URL
    if (!apiUrl || !anonKey || !serviceRoleKey || !mailpitUrl) fail('local Supabase status is missing required fields')
    assertLocalUrl(apiUrl)
    assertLocalUrl(mailpitUrl)

    console.log('[dev-auth-e2e] running playwright.dev-auth.config.ts against the local Supabase stack (npm run dev)...')
    const testEnv = {
      ...process.env,
      VITE_SUPABASE_URL: apiUrl,
      VITE_SUPABASE_PUBLISHABLE_KEY: anonKey,
      VITE_E2E: 'true',
      // Node-side only (the Playwright test-runner process) — never passed to
      // the browser page or the built app bundle.
      E2E_LOCAL_SERVICE_ROLE_KEY: serviceRoleKey,
      E2E_LOCAL_MAILPIT_URL: mailpitUrl,
    }
    const extraArgs = process.argv.slice(2)
    const testRes = spawnSync(
      'npx',
      ['playwright', 'test', '--config', 'playwright.dev-auth.config.ts', ...extraArgs],
      { shell: true, stdio: 'inherit', env: testEnv, cwd: ROOT },
    )
    process.exitCode = testRes.status ?? 1
  } finally {
    restore()
  }
}

main()
