import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Gate 40 — the TODO-marker guard.
 *
 * The Gate 20-a remaining-work audit found zero production TODO/FIXME/HACK
 * markers (appearances are historical/test/docs only). This file keeps it
 * that way: any new marker fails here instead of lingering as silent debt.
 * A marker that is genuinely needed must arrive with its own owner-approved
 * gate and an allowlist entry naming that gate — never silently.
 */

const ROOT = process.cwd()
const MARKER = /\b(TODO|FIXME|HACK|XXX|BUG)\b/

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) out.push(full)
  }
  return out
}

describe('no TODO/FIXME/HACK markers in shipped source', () => {
  it('fails on any marker outside test files', () => {
    const files = walk(join(ROOT, 'src'))
    expect(files.length).toBeGreaterThan(100) // sanity: it actually scanned the app
    const offenders: string[] = []
    for (const file of files) {
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, index) => {
        if (MARKER.test(line)) offenders.push(`${relative(ROOT, file)}:${index + 1}: ${line.trim()}`)
      })
    }
    expect(offenders, `shipped TODO/FIXME/HACK markers:\n${offenders.join('\n')}`).toEqual([])
  })
})
