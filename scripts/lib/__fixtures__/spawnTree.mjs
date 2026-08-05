import { spawn } from 'node:child_process'

/**
 * Test fixture for processTree.test.ts — a deliberately long-running,
 * deliberately uncooperative (ignores SIGTERM) process that itself spawns a
 * grandchild, so the test can prove `terminateChild` kills the WHOLE tree,
 * not just the immediate process. This mirrors the real incident being
 * regression-tested: the orchestrator's own `child.kill()` used to leave
 * exactly this shape (a live descendant under an apparently-killed parent)
 * running for hours.
 */

// Installed BEFORE anything else — a real race, caught empirically: the
// test reads GRANDCHILD_PID off stdout and immediately calls
// terminateChild(), which can deliver SIGTERM within the same
// millisecond. If that signal arrives before this handler is registered,
// Node's default SIGTERM action (immediate termination) fires instead of
// being ignored, killing this "stubborn" process for real and making
// terminateChild() resolve via the graceful path (`forced: false`) —
// exactly backwards from what this fixture exists to exercise. Never move
// this below the GRANDCHILD_PID readiness line again.
process.on('SIGTERM', () => {})

const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
// Machine-readable, single-line — the test parses this to get the
// grandchild's own pid and confirm it dies too, not just its parent. This
// is the test's readiness barrier: it must never be emitted before the
// SIGTERM handler above is installed (see that comment).
process.stdout.write(`GRANDCHILD_PID=${grandchild.pid}\n`)

setInterval(() => {}, 1000)
