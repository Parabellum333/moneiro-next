#!/usr/bin/env node
/**
 * Hotfix regression (post-login Suspense crash) — runs
 * playwright.dev-auth.config.ts against the real local Supabase stack, with
 * the real local API URL/anon/service-role keys supplied dynamically (never
 * hardcoded). Never touches Supabase remote, Cloudflare remote, migrations,
 * RLS, or CAPTCHA. Prints no secret in full.
 */

import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

function fail(message) {
  console.error(`\n[dev-auth-e2e] FATAL: ${message}\n`)
  process.exitCode = 1
  throw new Error(message)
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

function main() {
  const cliCheck = spawnSync('npx', ['supabase', '--version'], { shell: true, stdio: 'ignore', encoding: 'utf8' })
  if (cliCheck.status !== 0) fail('Supabase CLI is not available (npx supabase --version failed).')

  const status = getLocalStatus()
  const apiUrl = status.API_URL
  const anonKey = status.ANON_KEY ?? status.PUBLISHABLE_KEY
  const serviceRoleKey = status.SERVICE_ROLE_KEY
  if (!apiUrl || !anonKey || !serviceRoleKey) fail('local Supabase status is missing required fields')
  assertLocalUrl(apiUrl)

  console.log('[dev-auth-e2e] running playwright.dev-auth.config.ts against the local Supabase stack (npm run dev)...')
  const testEnv = {
    ...process.env,
    VITE_SUPABASE_URL: apiUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: anonKey,
    VITE_E2E: 'true',
    // Node-side only (the Playwright test-runner process) — never passed to
    // the browser page or the built app bundle.
    E2E_LOCAL_SERVICE_ROLE_KEY: serviceRoleKey,
  }
  const extraArgs = process.argv.slice(2)
  const testRes = spawnSync(
    'npx',
    ['playwright', 'test', '--config', 'playwright.dev-auth.config.ts', ...extraArgs],
    { shell: true, stdio: 'inherit', env: testEnv, cwd: ROOT },
  )
  process.exitCode = testRes.status ?? 1
}

main()
