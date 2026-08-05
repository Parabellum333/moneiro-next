import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isAlive, terminateChild } from './processTree.mjs'

/**
 * Etapa 7C.2c.1 — regression test for the process-termination bug that
 * caused a 4-hour hung orchestrator run: `child.kill()` on a process
 * spawned with `shell: true` on Windows only terminates the immediate
 * `cmd.exe` wrapper, never the real descendant tree underneath — the
 * orchestrator's own cleanup() logged "complete" while the real process
 * tree (and the open stdio handle keeping Node's event loop alive) lived on
 * for hours. These tests spawn REAL child processes (never mocked) and
 * assert the whole tree is actually gone afterward, not just that the kill
 * call didn't throw.
 */

const FIXTURE = resolve(import.meta.dirname, '__fixtures__/spawnTree.mjs')

const spawned: ReturnType<typeof spawn>[] = []
function spawnFixture() {
  // Mirrors the real call-site's own spawn options exactly
  // (scripts/run-account-deletion-local-e2e.mjs) — terminateChild()'s POSIX
  // path relies on the child having been spawned with `detached: true`
  // (processTree.mjs's own doc comment), which makes its pid double as its
  // process group id so `process.kill(-pid, …)` can reach the whole tree.
  // Without this, the group-kill throws ESRCH (the pid isn't a real group
  // leader) and silently falls back to killing only the immediate process —
  // confirmed directly to leave the grandchild alive, real, unreaped — the
  // exact gap this file exists to catch, just missing from its own fixture.
  const child = spawn(process.execPath, [FIXTURE], {
    stdio: ['ignore', 'pipe', 'ignore'],
    detached: process.platform !== 'win32',
  })
  spawned.push(child)
  return child
}

/** Reads the fixture's one `GRANDCHILD_PID=<n>` line from its stdout. */
function readGrandchildPid(child: ReturnType<typeof spawn>): Promise<number> {
  return new Promise((resolve, reject) => {
    let buf = ''
    child.stdout?.on('data', (d: Buffer) => {
      buf += d.toString()
      const match = /GRANDCHILD_PID=(\d+)/.exec(buf)
      if (match) resolve(Number(match[1]))
    })
    child.once('error', reject)
    setTimeout(() => reject(new Error('fixture never reported its grandchild pid')), 10_000)
  })
}

afterEach(() => {
  // Belt-and-suspenders — a failed assertion mid-test must never leave a
  // real process running past this file's own execution.
  for (const child of spawned.splice(0)) {
    if (child.pid != null && isAlive(child.pid)) {
      try {
        process.kill(child.pid, 'SIGKILL')
      } catch {
        // already gone
      }
    }
  }
})

describe('terminateChild', () => {
  it('an already-exited child is reported as already gone, with no signals needed', async () => {
    const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' })
    spawned.push(child)
    await new Promise((r) => child.once('exit', r))
    expect(isAlive(child.pid!)).toBe(false)

    const result = await terminateChild(child, { graceMs: 1000, forceWaitMs: 1000 })
    expect(result.alreadyGone).toBe(true)
  })

  it('kills the WHOLE process tree — parent AND grandchild — not just the immediate process', async () => {
    const child = spawnFixture()
    const grandchildPid = await readGrandchildPid(child)
    expect(isAlive(child.pid!)).toBe(true)
    expect(isAlive(grandchildPid)).toBe(true)

    const result = await terminateChild(child, { graceMs: 1500, forceWaitMs: 5000 })

    expect(result.confirmed).toBe(true)
    expect(isAlive(child.pid!)).toBe(false)
    // The regression this test exists for: the ORIGINAL bug left exactly
    // this grandchild alive after the parent was "killed."
    expect(isAlive(grandchildPid)).toBe(false)
  })

  it('falls back to a forced kill within a bounded time when the child ignores the graceful signal', async () => {
    const child = spawnFixture()
    await readGrandchildPid(child)

    const start = Date.now()
    const result = await terminateChild(child, { graceMs: 1500, forceWaitMs: 5000 })
    const elapsedMs = Date.now() - start

    expect(result.forced).toBe(true)
    expect(result.confirmed).toBe(true)
    // Finite bound, not "eventually" — the exact property missing from the
    // original bug. Generous slack over graceMs+forceWaitMs for CI jitter,
    // but nowhere near the hours the original incident actually hung for.
    expect(elapsedMs).toBeLessThan(1500 + 5000 + 5000)
  })
})
