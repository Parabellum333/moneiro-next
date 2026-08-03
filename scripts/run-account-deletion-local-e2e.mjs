#!/usr/bin/env node
/**
 * Etapa 7C.2c — orchestrates a REAL (non-mocked) end-to-end run of the
 * account-deletion confirmation flow against the local Supabase stack:
 *
 *   1. Confirms Docker + the Supabase CLI are available and the local stack
 *      is up (`supabase status`) — never silently skips.
 *   2. Force-removes any stale `supabase_edge_runtime_moneiro-next` container
 *      left over from a prior interrupted run (same technique
 *      security-tests-fx/localSupabase.ts's own removeStaleContainer() uses),
 *      then starts `supabase functions serve --env-file <tmp>` so
 *      `delete-account`/`account-deletion-status`/`export-household` run
 *      with the exact env vars they require in production
 *      (MONEIRO_ALLOWED_ORIGINS matching this suite's own baseURL,
 *      MONEIRO_DELETION_TOMBSTONE_SECRET) — the CLI's own default
 *      `supabase start` edge runtime has neither set.
 *   3. Runs playwright.account-deletion-local.config.ts (build + preview)
 *      against that stack, with the real local Supabase URL/anon/
 *      service-role key supplied dynamically — never hardcoded.
 *   4. ALWAYS kills the `functions serve` process tree and removes the
 *      container again on exit, even on failure/interrupt, so
 *      `supabase start`'s own default edge runtime comes back for every
 *      other suite next time (`supabase stop && supabase start`, or the
 *      next `supabase start`, recreates it).
 *
 * Every user this suite touches is a synthetic, freshly-created
 * `@example.test` fixture — never a real account — and this script refuses
 * to run against anything but a localhost/127.0.0.1 Supabase URL.
 *
 * Must only ever be run via `npm run test:e2e:account-deletion-local`.
 *
 * --- Etapa 7C.2c.1 hardening ------------------------------------------
 * Root-caused incident: `supabase functions serve` was spawned via
 * `shell: true` (Windows requires SOME shell layer to launch `.cmd`
 * wrapper scripts like `npx.cmd`/`supabase.cmd` — confirmed empirically:
 * `spawn('npx.cmd', args, {shell:false})` fails with EINVAL on this
 * platform, a documented Node.js limitation for .bat/.cmd files, not a
 * bug in this script). Killing that handle with plain `child.kill()` only
 * terminated the immediate `cmd.exe` wrapper, never the real
 * `supabase.js functions serve` process tree underneath it. The
 * orchestrator's own logic (Playwright run + cleanup()) completed
 * correctly and printed "cleanup complete." within ~3.5 minutes, but the
 * Node process itself never exited afterward — a leftover open stdio
 * handle from the un-killed grandchild process kept the event loop alive,
 * and the script sat there for hours until manually killed.
 *
 * Fixes, all required together:
 *   (1) `terminateChild()` (scripts/lib/processTree.mjs, unit-tested in
 *       processTree.test.ts) actually tears down the whole tree via
 *       `taskkill /t` on Windows (graceful, then `/f` forced after a
 *       bounded wait) — never a bare `.kill()`.
 *   (2) `docker`/`taskkill` themselves are real `.exe` binaries (confirmed
 *       empirically) and are spawned with `shell: false` throughout —
 *       `shell: true` remains ONLY for the `npx`/`supabase`/`playwright`
 *       invocations that Windows genuinely cannot launch without it, and
 *       every argument passed to those specific calls is a hardcoded
 *       literal or a script-generated temp path (never user/dynamic
 *       input), so the shell-injection risk `shell: true` nominally
 *       carries does not actually apply to them.
 *   (3) `cleanup()` is `async` and genuinely awaited everywhere it is
 *       called (the main `finally`, SIGINT/SIGTERM, the watchdog, and the
 *       top-level rejection handler) — `process.exit()` is never called
 *       before it has fully resolved.
 *   (4) A 20-minute unref'd watchdog remains as a last-resort ceiling —
 *       never load-bearing for a normal run, only a bound against this
 *       class of bug recurring in some new shape.
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { terminateChild } from './lib/processTree.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const EDGE_CONTAINER_NAME = 'supabase_edge_runtime_moneiro-next'
const APP_ORIGIN = 'http://localhost:4176'
// A fixed, non-secret, LOCAL-ONLY value — this suite never touches a real
// tombstone secret (that only exists in remote project config). Matches the
// same "clearly-fake local test secret" convention
// security-tests-data/deleteAccountEdgeLocal.test.ts already uses.
const TOMBSTONE_SECRET = 'account-deletion-e2e-local-tombstone-secret-do-not-reuse'

// A hard ceiling on the ENTIRE orchestrator run — see this file's own header
// comment for the incident this guards against. `.unref()`'d in main() so a
// normal, fully-resolved run is never gated on this timer.
const GLOBAL_TIMEOUT_MS = 20 * 60 * 1000

function fail(message) {
  console.error(`\n[account-deletion-local-e2e] FATAL: ${message}\n`)
  process.exitCode = 1
  throw new Error(message)
}

function removeStaleContainer() {
  try {
    spawnSync('docker', ['rm', '-f', EDGE_CONTAINER_NAME], { shell: false, stdio: 'ignore' })
  } catch {
    // nothing to remove — the common case
  }
}

function getLocalStatus() {
  // `npx supabase` requires the shell layer on Windows — see this file's
  // own header comment. Every argument here is a hardcoded literal.
  const res = spawnSync('npx', ['supabase', 'status', '-o', 'json'], {
    shell: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    encoding: 'utf8',
  })
  if (res.status !== 0) fail('could not read local Supabase status (is `supabase start` running?)')
  try {
    return JSON.parse(res.stdout)
  } catch {
    fail('local Supabase status was not valid JSON')
    return undefined
  }
}

function assertLocalUrl(url) {
  const host = new URL(url).hostname
  const allowed = host === 'localhost' || host === '127.0.0.1' || host === '::1'
  if (!allowed) fail(`refusing to continue: Supabase URL host "${host}" is not local`)
}

function startFunctionsServe(envFilePath, readyTimeoutMs = 30_000) {
  return new Promise((resolveReady, reject) => {
    // Same shell requirement as getLocalStatus() above — `npx` is a `.cmd`
    // wrapper on Windows. `detached: true` on POSIX makes the child's own
    // pid double as its process group id, which terminateChild() relies on
    // to kill the whole tree via `process.kill(-pid, …)`; on win32 this
    // flag is a no-op for our purposes (taskkill /t walks the real OS
    // parent-child tree regardless), so it is gated to non-Windows only to
    // avoid any surprise console-detach behavior there.
    const child = spawn('npx', ['supabase', 'functions', 'serve', '--env-file', envFilePath], {
      shell: true,
      env: process.env,
      detached: process.platform !== 'win32',
    })
    let ready = false
    let output = ''
    const onData = (d) => {
      output += d.toString()
      if (!ready && /Serving functions on/.test(output)) {
        ready = true
        resolveReady(child)
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.on('exit', (code) => {
      if (!ready) reject(new Error(`supabase functions serve exited before becoming ready (code ${code})`))
    })
    // Finite timeout on the readiness wait — never poll/wait unbounded.
    setTimeout(() => {
      if (!ready) reject(new Error('supabase functions serve did not become ready in time'))
    }, readyTimeoutMs)
  })
}

let functionsProcess = null
let envDir = null
let cleaned = false
let watchdog = null

/**
 * Genuinely async, genuinely awaited by every caller (see this file's own
 * header comment, fix (3)) — this is what makes "never call process.exit()
 * before cleanup has actually finished" true rather than aspirational.
 */
async function cleanup() {
  if (cleaned) return
  cleaned = true
  if (watchdog) {
    clearTimeout(watchdog)
    watchdog = null
  }
  console.log('[account-deletion-local-e2e] cleaning up (stopping functions serve, removing the container)...')
  // Order matters: kill the functions-serve process TREE first, fully, and
  // only then remove the container. Removing the container out from under a
  // still-attached `supabase functions serve` process leaves that CLI
  // process waiting on a now-broken log/attach stream, sometimes
  // indefinitely — exactly the shape of the original incident before the
  // tree-kill above existed.
  if (functionsProcess) {
    const result = await terminateChild(functionsProcess, { graceMs: 5000, forceWaitMs: 8000 })
    if (!result.confirmed) {
      console.error(
        '[account-deletion-local-e2e] WARNING: could not confirm the functions-serve process tree fully exited.',
      )
    }
    functionsProcess = null
  }
  removeStaleContainer()
  if (envDir) {
    try {
      rmSync(envDir, { recursive: true, force: true })
    } catch {
      // best-effort
    }
  }
  console.log('[account-deletion-local-e2e] cleanup complete.')
}

process.on('SIGINT', async () => {
  await cleanup()
  process.exit(130)
})
process.on('SIGTERM', async () => {
  await cleanup()
  process.exit(143)
})

async function main() {
  watchdog = setTimeout(async () => {
    console.error(
      `\n[account-deletion-local-e2e] FATAL: global ${GLOBAL_TIMEOUT_MS / 60000}-minute timeout exceeded — force exiting. ` +
        'This means something hung past cleanup(); check for a leftover `supabase functions serve` process.\n',
    )
    process.exitCode = 1
    await cleanup()
    process.exit(1)
  }, GLOBAL_TIMEOUT_MS)
  watchdog.unref()

  const docker = spawnSync('docker', ['info'], { shell: false, stdio: 'ignore' })
  if (docker.status !== 0) {
    fail('Docker is not running. This suite requires the real local Supabase stack — it must not silently skip.')
  }

  // `npx supabase` requires the shell layer on Windows — see this file's
  // own header comment.
  const cliCheck = spawnSync('npx', ['supabase', '--version'], { shell: true, stdio: 'ignore', encoding: 'utf8' })
  if (cliCheck.status !== 0) fail('Supabase CLI is not available (npx supabase --version failed).')

  const status = getLocalStatus()
  const apiUrl = status.API_URL
  const anonKey = status.ANON_KEY ?? status.PUBLISHABLE_KEY
  const serviceRoleKey = status.SERVICE_ROLE_KEY
  if (!apiUrl || !anonKey || !serviceRoleKey) fail('local Supabase status is missing required fields')
  assertLocalUrl(apiUrl)

  try {
    removeStaleContainer()

    envDir = mkdtempSync(join(tmpdir(), 'account-deletion-e2e-env-'))
    const envFilePath = join(envDir, '.env')
    writeFileSync(
      envFilePath,
      [
        `MONEIRO_ALLOWED_ORIGINS=${APP_ORIGIN}`,
        `MONEIRO_DELETION_TOMBSTONE_SECRET=${TOMBSTONE_SECRET}`,
        'MONEIRO_APP_URL=' + APP_ORIGIN,
      ].join('\n'),
      'utf8',
    )

    console.log('[account-deletion-local-e2e] starting `supabase functions serve` with local-only env...')
    functionsProcess = await startFunctionsServe(envFilePath, 30_000)
    console.log(`[account-deletion-local-e2e] functions serve is ready (pid ${functionsProcess.pid}).`)

    console.log('[account-deletion-local-e2e] running playwright.account-deletion-local.config.ts (build + preview)...')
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
    // `npx playwright` requires the shell layer on Windows — see this
    // file's own header comment. `extraArgs` are the orchestrator's own
    // CLI passthrough args (developer-supplied on the local command line,
    // e.g. `-- --grep foo`), not remote/untrusted input.
    const testRes = spawnSync(
      'npx',
      ['playwright', 'test', '--config', 'playwright.account-deletion-local.config.ts', ...extraArgs],
      { shell: true, stdio: 'inherit', env: testEnv, cwd: ROOT },
    )
    process.exitCode = testRes.status ?? 1
  } finally {
    await cleanup()
  }
}

if (!existsSync(resolve(ROOT, 'supabase/config.toml'))) fail('supabase/config.toml not found')
main().then(
  () => {
    // Belt-and-suspenders on top of terminateChild(): explicitly exit with
    // the real code rather than trusting the event loop to drain on its own
    // — exactly the assumption that caused the original multi-hour hang.
    // cleanup() has already fully resolved by this point (awaited in
    // main()'s own finally), so this is never a shortcut around it.
    process.exit(process.exitCode ?? 0)
  },
  async (err) => {
    console.error('[account-deletion-local-e2e] FATAL (unhandled):', err instanceof Error ? err.message : err)
    await cleanup()
    process.exit(1)
  },
)
