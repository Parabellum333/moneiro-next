import { spawnSync } from 'node:child_process'

/**
 * Etapa 7C.2c.1 — a real, bounded, graceful-then-forced process-tree
 * terminator. Extracted into its own module (rather than inlined in
 * run-account-deletion-local-e2e.mjs) specifically so it can be unit-tested
 * directly (see processTree.test.ts) against real spawned processes —
 * exactly the kind of process-lifecycle logic that is easy to get subtly
 * wrong and hard to notice broken (the original incident: cleanup() logged
 * "complete" while the real process tree was still alive for hours).
 *
 * Windows: `child.kill()` on a process spawned with `shell: true` only
 * terminates the immediate `cmd.exe` wrapper, never the real descendant
 * tree underneath it (this is exactly what caused a 4-hour hang — the
 * orchestrator's own logic finished and logged completion, but the actual
 * `supabase functions serve` process tree never died, leaving an open stdio
 * handle that kept Node's event loop alive indefinitely). `taskkill /t`
 * walks the real OS-level parent-child tree regardless of how the
 * immediate child was spawned, so it is used here unconditionally on win32.
 *
 * POSIX: relies on the caller having spawned the child with
 * `detached: true`, which makes the child's own pid double as its process
 * group id. `process.kill(-pid, signal)` (negative pid) then targets that
 * whole group. Falls back to a plain non-group kill if the child was not
 * actually detached (e.g. in a test that spawns a plain, non-detached
 * child) — best-effort, never throws.
 */

export function isAlive(pid) {
  if (pid == null) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true)
  return new Promise((resolve) => {
    let settled = false
    const finish = (ok) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.removeListener('exit', onExit)
      child.removeListener('close', onExit)
      resolve(ok)
    }
    const onExit = () => finish(true)
    child.once('exit', onExit)
    child.once('close', onExit)
    // Finite timeout — this is the exact class of bug being fixed here:
    // never wait on a process-exit event with no bound.
    const timer = setTimeout(() => finish(false), timeoutMs)
  })
}

function sendSignal(pid, { graceful }) {
  if (process.platform === 'win32') {
    const args = graceful ? ['/pid', String(pid), '/t'] : ['/pid', String(pid), '/t', '/f']
    spawnSync('taskkill', args, { shell: false, stdio: 'ignore' })
    return
  }
  const signal = graceful ? 'SIGTERM' : 'SIGKILL'
  try {
    process.kill(-pid, signal) // whole process group, if the child was spawned detached
  } catch {
    try {
      process.kill(pid, signal) // fallback: at least the immediate process
    } catch {
      // already gone — nothing to do
    }
  }
}

/**
 * Terminates `child` and its descendant tree: a graceful signal first,
 * bounded wait for real exit, then — only if still alive — a forced
 * kill, with its own bounded wait to confirm. Never assumes success;
 * every stage is observed via a real event or an explicit liveness check,
 * never inferred from "the kill call didn't throw."
 *
 * Returns a small status object rather than throwing — this is cleanup
 * code, called from `finally` blocks and signal handlers, and must never
 * itself become the reason a shutdown sequence aborts partway through.
 */
export async function terminateChild(child, { graceMs = 5000, forceWaitMs = 5000 } = {}) {
  if (!child || child.pid == null) return { alreadyGone: true, graceful: false, forced: false, confirmed: true }
  const pid = child.pid
  if (!isAlive(pid)) return { alreadyGone: true, graceful: false, forced: false, confirmed: true }

  sendSignal(pid, { graceful: true })
  const exitedGracefully = await waitForExit(child, graceMs)
  if (exitedGracefully) return { alreadyGone: false, graceful: true, forced: false, confirmed: true }

  sendSignal(pid, { graceful: false })
  const exitedAfterForce = await waitForExit(child, forceWaitMs)
  return {
    alreadyGone: false,
    graceful: false,
    forced: true,
    // A final direct liveness check, independent of the event listener —
    // belt-and-suspenders in case the child's own 'exit'/'close' events
    // never fire even though the OS process is actually gone (observed on
    // some detached-tree shapes).
    confirmed: exitedAfterForce || !isAlive(pid),
  }
}
