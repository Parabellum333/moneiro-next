import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Security Gate 5S.1a — GHSA-qwww-vcr4-c8h2 only affects React Router's
 * unstable RSC APIs (per the advisory's own text). Moneiro is a client-only
 * Vite SPA in Data Mode (createBrowserRouter + createRoot, no SSR, no
 * Framework Mode) and accepts the advisory as a temporary, documented
 * exception on that basis — see docs/security.md. This guard is what keeps
 * that exception true: it fails the moment any RSC/SSR/manual-hydration API
 * or file is introduced, so the exception can never silently go stale.
 */

const FORBIDDEN_IDENTIFIERS = [
  /\bunstable_\w*RSC\w*\b/,
  /\bunstable_createCallServer\b/,
  /\bunstable_getRSCStream\b/,
  /\bunstable_matchRSCServerRequest\b/,
  /\bunstable_routeRSCServerRequest\b/,
  /\bhydrateRoot\b/,
]

const FORBIDDEN_FILENAME = /^(entry\.(rsc|ssr|server)\.|react-router\.config\.)/

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const name of entries) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name === 'node_modules' || name === 'dist' || name === 'coverage') continue
      walk(p, out)
    } else {
      out.push(p)
    }
  }
  return out
}

describe('no React Router RSC/SSR/manual-hydration APIs (5S.1a)', () => {
  it('src/ contains no forbidden RSC/SSR identifiers and no entry.rsc/ssr/server/react-router.config files', () => {
    const SRC = resolve(process.cwd(), 'src')
    const self = resolve(__filename)
    const offenders: string[] = []

    for (const file of walk(SRC)) {
      if (resolve(file) === self) continue
      const name = file.split(/[\\/]/).pop()!
      if (FORBIDDEN_FILENAME.test(name)) {
        offenders.push(`${file}: forbidden RSC/SSR/Framework-Mode file name`)
        continue
      }
      if (!CODE_EXT.test(name)) continue
      const source = readFileSync(file, 'utf8')
      for (const re of FORBIDDEN_IDENTIFIERS) {
        const m = re.exec(source)
        if (m) offenders.push(`${file}: forbidden identifier "${m[0]}"`)
      }
    }

    expect(
      offenders,
      `RSC/SSR/manual-hydration API introduced — this invalidates the GHSA-qwww-vcr4-c8h2 exception documented in docs/security.md:\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('the project root has no react-router.config.* or entry.rsc/ssr/server.* (Framework Mode markers)', () => {
    const ROOT = resolve(process.cwd())
    const offenders = readdirSync(ROOT).filter((name) => FORBIDDEN_FILENAME.test(name))
    expect(offenders, `Framework Mode entry/config files found at repo root:\n${offenders.join('\n')}`).toEqual([])
  })

  it('package.json declares no @react-router/dev dependency', () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    expect(pkg.dependencies?.['@react-router/dev']).toBeUndefined()
    expect(pkg.devDependencies?.['@react-router/dev']).toBeUndefined()
  })

  it('the SPA entry point renders via createRoot (client-only, no SSR/hydration)', () => {
    const entry = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8')
    expect(entry).toMatch(/\bcreateRoot\s*\(/)
    expect(entry).not.toMatch(/\bhydrateRoot\s*\(/)
  })
})
