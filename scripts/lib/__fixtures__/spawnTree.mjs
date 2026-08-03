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

const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
// Machine-readable, single-line — the test parses this to get the
// grandchild's own pid and confirm it dies too, not just its parent.
process.stdout.write(`GRANDCHILD_PID=${grandchild.pid}\n`)

// Deliberately ignore SIGTERM — proves terminateChild's forced fallback
// actually engages and works, rather than only ever exercising the
// graceful path (which some platforms silently no-op for a headless
// process without a message loop, e.g. Windows without /f).
process.on('SIGTERM', () => {})

setInterval(() => {}, 1000)
