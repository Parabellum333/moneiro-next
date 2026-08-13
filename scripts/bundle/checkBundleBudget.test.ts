import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  classifyGraph,
  cssFilesOf,
  findEntryKey,
  jsFilesOf,
  staticClosureKeys,
  toPosixPath,
} from './bundleGraph.mjs'
import {
  combineVerdicts,
  verdictAbsolute,
  verdictHybrid,
  verdictPercentVsBaseline,
} from './bundleBudgetPolicy.mjs'

/**
 * Premium 1.0 Gate 4b — unit tests for the bundle-budget graph classifier
 * and threshold policy. Deliberately synthetic, hand-built manifest
 * fixtures throughout — never the real `dist` — so these stay fast,
 * deterministic, and independent of whatever the app's real bundle graph
 * happens to look like on a given day. Windows/POSIX path separators are
 * both exercised (`checkBundleBudget.mjs`'s own file-collection helper
 * normalizes to forward slashes; these fixtures use plain manifest `file`
 * strings, which Vite always emits with forward slashes regardless of OS).
 */

describe('bundleGraph — findEntryKey', () => {
  it('finds the single isEntry:true record', () => {
    const manifest = { 'index.html': { file: 'assets/index.js', isEntry: true } }
    expect(findEntryKey(manifest)).toBe('index.html')
  })

  it('throws a clear error when no entry exists', () => {
    const manifest = { 'a.ts': { file: 'a.js' } }
    expect(() => findEntryKey(manifest)).toThrow(/no manifest entry/i)
  })
})

describe('bundleGraph — staticClosureKeys (recursive static imports)', () => {
  it('resolves a single-node closure when the entry has no static imports', () => {
    const manifest = { 'index.html': { file: 'entry.js', isEntry: true } }
    const keys = staticClosureKeys(manifest, 'index.html')
    expect([...keys]).toEqual(['index.html'])
  })

  it('recurses through a chain of static imports', () => {
    const manifest = {
      'index.html': { file: 'entry.js', isEntry: true, imports: ['a.ts'] },
      'a.ts': { file: 'a.js', imports: ['b.ts'] },
      'b.ts': { file: 'b.js' },
    }
    const keys = staticClosureKeys(manifest, 'index.html')
    expect([...keys].sort()).toEqual(['a.ts', 'b.ts', 'index.html'])
  })

  it('does not follow dynamicImports (only imports)', () => {
    const manifest = {
      'index.html': { file: 'entry.js', isEntry: true, dynamicImports: ['lazy.ts'] },
      'lazy.ts': { file: 'lazy.js' },
    }
    const keys = staticClosureKeys(manifest, 'index.html')
    expect([...keys]).toEqual(['index.html'])
  })

  it('handles a diamond (two paths to the same module) without infinite recursion', () => {
    const manifest = {
      'index.html': { file: 'entry.js', isEntry: true, imports: ['a.ts', 'b.ts'] },
      'a.ts': { file: 'a.js', imports: ['shared.ts'] },
      'b.ts': { file: 'b.js', imports: ['shared.ts'] },
      'shared.ts': { file: 'shared.js' },
    }
    const keys = staticClosureKeys(manifest, 'index.html')
    expect([...keys].sort()).toEqual(['a.ts', 'b.ts', 'index.html', 'shared.ts'])
  })

  it('throws a clear error when a referenced key is missing from the manifest', () => {
    const manifest = { 'index.html': { file: 'entry.js', isEntry: true, imports: ['ghost.ts'] } }
    expect(() => staticClosureKeys(manifest, 'index.html')).toThrow(/missing a key referenced/i)
  })
})

describe('bundleGraph — classifyGraph (direct vs. deeper dynamic, shared-chunk dedup)', () => {
  it('separates direct dynamic imports (level 1) from deeper/nested ones', () => {
    const manifest = {
      'index.html': { file: 'entry.js', isEntry: true, dynamicImports: ['pageA.tsx'] },
      'pageA.tsx': { file: 'pageA.js', dynamicImports: ['modal.tsx'] },
      'modal.tsx': { file: 'modal.js' },
    }
    const graph = classifyGraph(manifest)
    expect([...graph.directDynamicKeys]).toEqual(['pageA.tsx'])
    expect([...graph.remainingDynamicKeys]).toEqual(['modal.tsx'])
  })

  it('counts a chunk shared between two lazy pages only once (dedup by key, not by edge)', () => {
    const manifest = {
      'index.html': { file: 'entry.js', isEntry: true, dynamicImports: ['pageA.tsx', 'pageB.tsx'] },
      'pageA.tsx': { file: 'pageA.js', dynamicImports: ['shared-widget.tsx'] },
      'pageB.tsx': { file: 'pageB.js', dynamicImports: ['shared-widget.tsx'] },
      'shared-widget.tsx': { file: 'sharedWidget.js' },
    }
    const graph = classifyGraph(manifest)
    expect([...graph.remainingDynamicKeys]).toEqual(['shared-widget.tsx'])
    const jsFiles = jsFilesOf(manifest, graph.remainingDynamicKeys)
    expect(jsFiles).toEqual(['sharedWidget.js'])
  })

  it('excludes a dynamic chunk from "remaining" when it is also reachable via the static closure', () => {
    const manifest = {
      'index.html': { file: 'entry.js', isEntry: true, imports: ['core.ts'], dynamicImports: ['pageA.tsx'] },
      'core.ts': { file: 'core.js' },
      'pageA.tsx': { file: 'pageA.js', imports: ['core.ts'] },
    }
    const graph = classifyGraph(manifest)
    expect(graph.staticKeys.has('core.ts')).toBe(true)
    expect(graph.remainingDynamicKeys.has('core.ts')).toBe(false)
  })

  it('identifies the OCR branch via src path and follows only its dynamicImports (not its static imports)', () => {
    const manifest = {
      'index.html': { file: 'entry.js', isEntry: true, dynamicImports: ['src/features/receipts/ocr/components/ReceiptScanModal.tsx'] },
      'src/features/receipts/ocr/components/ReceiptScanModal.tsx': {
        file: 'ReceiptScanModal.js',
        src: 'src/features/receipts/ocr/components/ReceiptScanModal.tsx',
        imports: ['shared-ui.tsx'],
        dynamicImports: ['tesseract-wrapper.ts'],
      },
      'shared-ui.tsx': { file: 'sharedUi.js' },
      'tesseract-wrapper.ts': { file: 'tesseractWrapper.js' },
    }
    const graph = classifyGraph(manifest)
    const ocrFiles = jsFilesOf(manifest, graph.ocrKeys).sort()
    expect(ocrFiles).toEqual(['ReceiptScanModal.js', 'tesseractWrapper.js'])
    expect(ocrFiles).not.toContain('sharedUi.js')
  })

  it('throws when the entry declares a dynamic import the manifest has no record for', () => {
    const manifest = { 'index.html': { file: 'entry.js', isEntry: true, dynamicImports: ['ghost.tsx'] } }
    expect(() => classifyGraph(manifest)).toThrow(/missing a key referenced/i)
  })
})

describe('bundleGraph — jsFilesOf / cssFilesOf', () => {
  it('collects unique CSS files across a key set, deduped by output path', () => {
    const manifest = {
      a: { file: 'a.js', css: ['shared.css', 'a-only.css'] },
      b: { file: 'b.js', css: ['shared.css'] },
    }
    const css = cssFilesOf(manifest, new Set(['a', 'b']))
    expect(css.sort()).toEqual(['a-only.css', 'shared.css'])
  })

  it('ignores non-.js file entries (e.g. a stray .css-only manifest record) when collecting JS files', () => {
    const manifest = { a: { file: 'a.js' }, b: { file: 'b.css' } }
    const jsFiles = jsFilesOf(manifest, new Set(['a', 'b']))
    expect(jsFiles).toEqual(['a.js'])
  })
})

describe('bundleBudgetPolicy — verdictAbsolute', () => {
  it('passes strictly under the warning ceiling', () => {
    expect(verdictAbsolute(100, 200, 300)).toBe('pass')
  })
  it('warns strictly between warning and fail', () => {
    expect(verdictAbsolute(250, 200, 300)).toBe('warning')
  })
  it('fails strictly over the fail ceiling', () => {
    expect(verdictAbsolute(301, 200, 300)).toBe('fail')
  })
  it('treats exactly-at-threshold as still passing/warning (only OVER triggers escalation)', () => {
    expect(verdictAbsolute(200, 200, 300)).toBe('pass')
    expect(verdictAbsolute(300, 200, 300)).toBe('warning')
  })
})

describe('bundleBudgetPolicy — verdictPercentVsBaseline', () => {
  it('passes at or under the baseline (a reduction is never a failure)', () => {
    expect(verdictPercentVsBaseline(900, 1000, 0.15, 0.30)).toBe('pass')
    expect(verdictPercentVsBaseline(1000, 1000, 0.15, 0.30)).toBe('pass')
  })
  it('warns at +15.01% growth', () => {
    expect(verdictPercentVsBaseline(1151, 1000, 0.15, 0.30)).toBe('warning')
  })
  it('does not warn at exactly +15% growth (only OVER triggers)', () => {
    expect(verdictPercentVsBaseline(1150, 1000, 0.15, 0.30)).toBe('pass')
  })
  it('fails at +30.01% growth', () => {
    expect(verdictPercentVsBaseline(1301, 1000, 0.15, 0.30)).toBe('fail')
  })
  it('never fails when the baseline is zero (avoids a division-by-zero false failure)', () => {
    expect(verdictPercentVsBaseline(500, 0, 0.15, 0.30)).toBe('pass')
  })
})

describe('bundleGraph — toPosixPath', () => {
  it('normalizes Windows backslashes to forward slashes', () => {
    expect(toPosixPath('assets\\index-ABC.js')).toBe('assets/index-ABC.js')
  })
  it('leaves an already-POSIX path unchanged', () => {
    expect(toPosixPath('assets/index-ABC.js')).toBe('assets/index-ABC.js')
  })
})

describe('checkBundleBudget.mjs — real subprocess execution against synthetic fixtures', () => {
  const scriptPath = join(import.meta.dirname, 'checkBundleBudget.mjs')

  function runAgainst(distDir, baselinePath) {
    try {
      const stdout = execFileSync('node', [scriptPath], {
        encoding: 'utf8',
        env: { ...process.env, BUNDLE_BUDGET_DIST_DIR: distDir, BUNDLE_BUDGET_BASELINE_PATH: baselinePath },
      })
      return { exitCode: 0, stdout, stderr: '' }
    } catch (err) {
      return { exitCode: err.status ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' }
    }
  }

  const realBaselinePath = join(import.meta.dirname, 'bundle-budget-baseline.json')

  it('exits 1 with a clear message when the manifest file does not exist', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'bundle-budget-test-'))
    try {
      const result = runAgainst(tmp, realBaselinePath)
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toMatch(/could not read Vite build manifest/i)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('exits 1 with a clear message when the manifest has no entry (isEntry: true)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'bundle-budget-test-'))
    try {
      mkdirSync(join(tmp, '.vite'), { recursive: true })
      writeFileSync(join(tmp, '.vite', 'manifest.json'), JSON.stringify({ 'a.ts': { file: 'a.js' } }))
      const result = runAgainst(tmp, realBaselinePath)
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toMatch(/no manifest entry/i)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('runs a full synthetic build end-to-end: PASS when every metric is under warning', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'bundle-budget-test-'))
    try {
      mkdirSync(join(tmp, '.vite'), { recursive: true })
      mkdirSync(join(tmp, 'assets'), { recursive: true })
      writeFileSync(join(tmp, 'assets', 'entry.js'), 'console.log("entry")')
      writeFileSync(join(tmp, 'assets', 'ocr.js'), 'console.log("ocr")')
      writeFileSync(join(tmp, 'assets', 'entry.css'), 'body{color:red}')
      const manifest = {
        'index.html': {
          file: 'assets/entry.js',
          isEntry: true,
          dynamicImports: ['src/features/receipts/ocr/components/ReceiptScanModal.tsx'],
          css: ['assets/entry.css'],
        },
        'src/features/receipts/ocr/components/ReceiptScanModal.tsx': {
          file: 'assets/ocr.js',
          src: 'src/features/receipts/ocr/components/ReceiptScanModal.tsx',
        },
      }
      writeFileSync(join(tmp, '.vite', 'manifest.json'), JSON.stringify(manifest))

      const baseline = {
        thresholds: {
          initialStaticClosureGzip: { warningKiB: 280, failKiB: 320 },
          largestChunkGzip: { warningKiB: 300, failKiB: 350 },
          totalAppJsGzip: { warningKiB: 650, failKiB: 750, warningPct: 0.15, failPct: 0.30 },
          cssGzip: { warningKiB: 10, failKiB: 14 },
          ocrGzip: { warningKiB: 75, failKiB: 90 },
          directDynamicGzip: { warningKiB: 180, failKiB: 210 },
        },
        baseline: {
          initialStaticClosureGzipBytes: 100,
          totalAppJsGzipBytes: 200,
          cssGzipBytes: 100,
          ocrGzipBytes: 100,
          largestDirectDynamicGzipBytes: 100,
          largestChunkGzipBytes: 100,
        },
      }
      const tmpBaselinePath = join(tmp, 'baseline.json')
      writeFileSync(tmpBaselinePath, JSON.stringify(baseline))

      const result = runAgainst(tmp, tmpBaselinePath)
      expect(result.exitCode, `expected PASS, got:\n${result.stdout}\n${result.stderr}`).toBe(0)
      expect(result.stdout).toMatch(/OVERALL: PASS/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('exits 1 (FAIL) when a synthetic build breaches an absolute fail threshold', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'bundle-budget-test-'))
    try {
      mkdirSync(join(tmp, '.vite'), { recursive: true })
      mkdirSync(join(tmp, 'assets'), { recursive: true })
      // High-entropy (random) bytes barely compress at all — unlike
      // repeated/low-entropy content, gzip can't shrink this much, so the
      // post-gzip size reliably stays well past a 1 KiB fail threshold.
      writeFileSync(join(tmp, 'assets', 'entry.js'), randomBytes(20_000).toString('base64'))
      writeFileSync(join(tmp, 'assets', 'ocr.js'), 'console.log("ocr")')
      const manifest = {
        'index.html': {
          file: 'assets/entry.js',
          isEntry: true,
          dynamicImports: ['src/features/receipts/ocr/components/ReceiptScanModal.tsx'],
        },
        'src/features/receipts/ocr/components/ReceiptScanModal.tsx': {
          file: 'assets/ocr.js',
          src: 'src/features/receipts/ocr/components/ReceiptScanModal.tsx',
        },
      }
      writeFileSync(join(tmp, '.vite', 'manifest.json'), JSON.stringify(manifest))

      const baseline = {
        thresholds: {
          initialStaticClosureGzip: { warningKiB: 1, failKiB: 2 },
          largestChunkGzip: { warningKiB: 500, failKiB: 600 },
          totalAppJsGzip: { warningKiB: 500, failKiB: 600, warningPct: 0.15, failPct: 0.30 },
          cssGzip: { warningKiB: 500, failKiB: 600 },
          ocrGzip: { warningKiB: 500, failKiB: 600 },
          directDynamicGzip: { warningKiB: 500, failKiB: 600 },
        },
        baseline: {
          initialStaticClosureGzipBytes: 500,
          totalAppJsGzipBytes: 500_000,
          cssGzipBytes: 500,
          ocrGzipBytes: 500,
          largestDirectDynamicGzipBytes: 500,
          largestChunkGzipBytes: 500,
        },
      }
      const tmpBaselinePath = join(tmp, 'baseline.json')
      writeFileSync(tmpBaselinePath, JSON.stringify(baseline))

      const result = runAgainst(tmp, tmpBaselinePath)
      expect(result.exitCode).toBe(1)
      expect(result.stdout + result.stderr).toMatch(/FAIL — Initial static closure/)
      expect(result.stdout).toMatch(/OVERALL: FAIL/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})

describe('bundleBudgetPolicy — verdictHybrid and combineVerdicts', () => {
  it('fails when only the absolute ceiling is breached (percent still under baseline)', () => {
    const v = verdictHybrid(400 * 1024, { warningBytes: 300 * 1024, failBytes: 350 * 1024, baselineBytes: 400 * 1024, warningPct: 0.15, failPct: 0.30 })
    expect(v).toBe('fail')
  })
  it('fails when only the percent-vs-baseline growth is breached (absolute still under warning)', () => {
    const v = verdictHybrid(1310, { warningBytes: 1_000_000, failBytes: 2_000_000, baselineBytes: 1000, warningPct: 0.15, failPct: 0.30 })
    expect(v).toBe('fail')
  })
  it('passes only when both checks pass', () => {
    const v = verdictHybrid(1000, { warningBytes: 2000, failBytes: 3000, baselineBytes: 1000, warningPct: 0.15, failPct: 0.30 })
    expect(v).toBe('pass')
  })
  it('combineVerdicts picks the worst of any mix', () => {
    expect(combineVerdicts('pass', 'warning', 'pass')).toBe('warning')
    expect(combineVerdicts('pass', 'warning', 'fail')).toBe('fail')
    expect(combineVerdicts('pass', 'pass')).toBe('pass')
    expect(combineVerdicts()).toBe('pass')
  })
})
