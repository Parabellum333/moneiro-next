import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Security Gate 5S.3a — static proof that no Turnstile/CAPTCHA *secret* ever
 * enters the frontend. The Turnstile secret key belongs only in Supabase's
 * own Auth settings (server-side, configured directly in the Supabase
 * dashboard/API in 5S.3b) — it must never exist in this repository at all.
 * Only the PUBLIC site key (VITE_TURNSTILE_SITE_KEY) is ever referenced here.
 */

const FORBIDDEN_SECRET_NAME = /turnstile[_-]?secret|captcha[_-]?secret|secret[_-]?key.*turnstile/i
const CODE_EXT = /\.(ts|tsx|js|jsx)$/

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
    } else if (CODE_EXT.test(name)) {
      out.push(p)
    }
  }
  return out
}

describe('Turnstile secret key never enters the frontend (static scan)', () => {
  it('no source file references a Turnstile/CAPTCHA secret-key variable', () => {
    const SRC = resolve(process.cwd(), 'src')
    const offenders: string[] = []
    for (const file of walk(SRC)) {
      const source = readFileSync(file, 'utf8')
      if (FORBIDDEN_SECRET_NAME.test(source)) offenders.push(file)
    }
    expect(offenders, `forbidden secret-key reference found:\n${offenders.join('\n')}`).toEqual([])
  })

  it('.env.example only documents the public site key, never a secret', () => {
    const envExample = readFileSync(resolve(process.cwd(), '.env.example'), 'utf8')
    expect(envExample).toContain('VITE_TURNSTILE_SITE_KEY')
    expect(FORBIDDEN_SECRET_NAME.test(envExample)).toBe(false)
  })

  it('vite.config.ts never references a Turnstile/CAPTCHA secret', () => {
    const viteConfig = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8')
    expect(FORBIDDEN_SECRET_NAME.test(viteConfig)).toBe(false)
  })
})
