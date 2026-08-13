#!/usr/bin/env node
/**
 * Premium 1.0 Gate 4b — the bundle-size guardrail. Reads the real Vite
 * build manifest (`dist/.vite/manifest.json`, requires `npm run build` to
 * have already run — this script never rebuilds), classifies the real
 * import graph (scripts/bundle/bundleGraph.mjs), computes real gzip sizes
 * (`node:zlib`, level 9, deterministic), and checks each metric against
 * the versioned thresholds in `scripts/bundle/bundle-budget-baseline.json`
 * (scripts/bundle/bundleBudgetPolicy.mjs). Zero new dependency — Node
 * stdlib only (`fs`, `path`, `zlib`, `url`).
 *
 * Usage: node scripts/bundle/checkBundleBudget.mjs
 * Exit 0: every metric at or under its warning threshold (warnings, if
 * any, are still printed — they never change the exit code).
 * Exit 1: any metric over its fail threshold, or the manifest/dist/entry/
 * OCR branch cannot be found (a config problem must not silently pass).
 *
 * This script never writes to `dist/` and never mutates the baseline file
 * — updating the baseline is a deliberate, separate, human-reviewed edit
 * to bundle-budget-baseline.json in its own commit.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyGraph, cssFilesOf, jsFilesOf, toPosixPath } from './bundleGraph.mjs'
import { combineVerdicts, verdictAbsolute, verdictHybrid, verdictPercentVsBaseline } from './bundleBudgetPolicy.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '../..')
// Test-only escape hatch (checkBundleBudget.test.ts spawns this script
// against a synthetic temp `dist` to prove the "manifest/entry missing"
// error paths, without touching the real build output). Unset in every
// real invocation (local dev, CI) — defaults to the real dist/.
const DIST = process.env.BUNDLE_BUDGET_DIST_DIR ? resolve(process.env.BUNDLE_BUDGET_DIST_DIR) : join(ROOT, 'dist')
const MANIFEST_PATH = join(DIST, '.vite', 'manifest.json')
const BASELINE_PATH = process.env.BUNDLE_BUDGET_BASELINE_PATH ? resolve(process.env.BUNDLE_BUDGET_BASELINE_PATH) : join(__dirname, 'bundle-budget-baseline.json')

const KiB = 1024
const VERDICT_SYMBOL = { pass: 'PASS', warning: 'WARN', fail: 'FAIL' }

function fail(message) {
  console.error(`[bundle-budget] FATAL: ${message}`)
  process.exit(1)
}

function loadJson(path, label) {
  let raw
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    fail(`could not read ${label} at ${path}. Run "npm run build" first.`)
  }
  try {
    return JSON.parse(raw)
  } catch {
    fail(`${label} at ${path} is not valid JSON.`)
  }
}

/** Deterministic gzip size in bytes, memoized per output file — a file
 *  reachable from multiple parents is only ever compressed once. */
function makeGzipSizer() {
  const cache = new Map()
  return function gzipSizeOf(distRelativeFile) {
    if (cache.has(distRelativeFile)) return cache.get(distRelativeFile)
    let buf
    try {
      buf = readFileSync(join(DIST, distRelativeFile))
    } catch {
      fail(`build output file referenced by the manifest is missing on disk: ${distRelativeFile}`)
    }
    const size = gzipSync(buf, { level: 9 }).length
    cache.set(distRelativeFile, size)
    return size
  }
}

function sumGzip(files, gzipSizeOf) {
  return files.reduce((total, f) => total + gzipSizeOf(f), 0)
}

function fmtKiB(bytes) {
  return `${(bytes / KiB).toFixed(2)} KiB`
}

function reportMetric(name, verdict, actual, warningBytes, failBytes) {
  const line = `[bundle-budget] ${VERDICT_SYMBOL[verdict]} — ${name}: ${fmtKiB(actual)} (warning ${fmtKiB(warningBytes)}, fail ${fmtKiB(failBytes)})`
  if (verdict === 'fail') console.error(line)
  else if (verdict === 'warning') console.warn(line)
  else console.log(line)
}

/** Every non-`.vite` file under `dist`, as paths relative to `dist`
 *  (forward-slash, Windows-safe — see the manifest's own `file` values,
 *  which use the same convention). */
function walkDist(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.vite') continue
    const abs = join(dir, entry.name)
    if (entry.isDirectory()) {
      walkDist(abs, out)
    } else {
      out.add(toPosixPath(abs.slice(DIST.length + 1)))
    }
  }
}

/**
 * Independent, best-effort recomputation of vite-plugin-pwa's own precache
 * total, mirroring the SAME glob family declared in vite.config.ts
 * (`**\/*.{js,css,html,ico,svg}`, `**\/*.map` excluded) plus the assets the
 * plugin precaches automatically outside that glob (manifest.webmanifest
 * and every icon — see vite.config.ts's own `includeAssets` comment).
 * Report-only, no threshold: this figure and the plugin's own build-log
 * number have not yet been reconciled to the byte (approved policy,
 * Faza H #7).
 */
function estimatePwaPrecacheBytes() {
  try {
    const files = new Set()
    walkDist(DIST, files)
    let totalBytes = 0
    let count = 0
    for (const f of files) {
      if (!/\.(js|css|html|ico|svg)$/.test(f) || f.endsWith('.map')) continue
      // Workbox never precaches its own runtime files — a service worker
      // can't sensibly precache itself. Confirmed empirically: including
      // these matched vite-plugin-pwa's own build-log count exactly (87
      // files); leaving them in over-counted by 2.
      if (f === 'sw.js' || /^workbox-.*\.js$/.test(f)) continue
      totalBytes += statSync(join(DIST, f)).size
      count += 1
    }
    for (const extra of [
      'manifest.webmanifest',
      'apple-touch-icon.png',
      'pwa-192x192.png',
      'pwa-512x512.png',
      'maskable-icon-192x192.png',
      'maskable-icon-512x512.png',
    ]) {
      try {
        totalBytes += statSync(join(DIST, extra)).size
        count += 1
      } catch {
        // Optional — not every build necessarily has every icon variant.
      }
    }
    return { totalBytes, count }
  } catch {
    return null
  }
}

function main() {
  const manifest = loadJson(MANIFEST_PATH, 'Vite build manifest')
  const baseline = loadJson(BASELINE_PATH, 'bundle budget baseline')

  let graph
  try {
    graph = classifyGraph(manifest)
  } catch (err) {
    fail(err.message)
    return
  }

  const gzipSizeOf = makeGzipSizer()

  const staticJsFiles = jsFilesOf(manifest, graph.staticKeys)
  const staticCssFiles = cssFilesOf(manifest, graph.staticKeys)
  const directDynamicJsFiles = jsFilesOf(manifest, graph.directDynamicKeys)
  const remainingDynamicJsFiles = jsFilesOf(manifest, graph.remainingDynamicKeys)
  const remainingDynamicCssFiles = cssFilesOf(manifest, graph.remainingDynamicKeys)
  const ocrJsFiles = jsFilesOf(manifest, graph.ocrKeys)

  const allAppJsFiles = [...new Set([...staticJsFiles, ...directDynamicJsFiles, ...remainingDynamicJsFiles])]
  const allAppCssFiles = [...new Set([...staticCssFiles, ...remainingDynamicCssFiles])]

  if (staticJsFiles.length === 0) {
    fail("the entry's initial static closure resolved to zero JS files — something is wrong with the manifest or the graph classification.")
    return
  }
  if (ocrJsFiles.length === 0) {
    fail('the OCR/Tesseract branch resolved to zero JS files — the src/features/receipts/ocr/ entry point may have moved; update bundleGraph.mjs\'s OCR match if this is an intentional rename.')
    return
  }

  const initialStaticClosureBytes = sumGzip(staticJsFiles, gzipSizeOf)
  const totalAppJsBytes = sumGzip(allAppJsFiles, gzipSizeOf)
  const totalCssBytes = sumGzip(allAppCssFiles, gzipSizeOf)
  const ocrBytes = sumGzip(ocrJsFiles, gzipSizeOf)

  const perFileSizes = allAppJsFiles.map((f) => ({ file: f, bytes: gzipSizeOf(f) }))
  const largestChunk = perFileSizes.reduce((max, cur) => (cur.bytes > max.bytes ? cur : max), { file: null, bytes: 0 })

  const directDynamicSizes = directDynamicJsFiles
    .map((f) => ({ file: f, bytes: gzipSizeOf(f) }))
    .sort((a, b) => b.bytes - a.bytes)
  const largestDirectDynamic = directDynamicSizes[0] ?? { file: null, bytes: 0 }
  const directDynamicTotalBytes = directDynamicSizes.reduce((t, s) => t + s.bytes, 0)

  const t = baseline.thresholds
  const b = baseline.baseline

  const verdicts = {
    initialStaticClosure: verdictAbsolute(initialStaticClosureBytes, t.initialStaticClosureGzip.warningKiB * KiB, t.initialStaticClosureGzip.failKiB * KiB),
    largestChunk: verdictAbsolute(largestChunk.bytes, t.largestChunkGzip.warningKiB * KiB, t.largestChunkGzip.failKiB * KiB),
    totalAppJs: verdictHybrid(totalAppJsBytes, {
      warningBytes: t.totalAppJsGzip.warningKiB * KiB,
      failBytes: t.totalAppJsGzip.failKiB * KiB,
      baselineBytes: b.totalAppJsGzipBytes,
      warningPct: t.totalAppJsGzip.warningPct,
      failPct: t.totalAppJsGzip.failPct,
    }),
    css: verdictAbsolute(totalCssBytes, t.cssGzip.warningKiB * KiB, t.cssGzip.failKiB * KiB),
    ocr: verdictAbsolute(ocrBytes, t.ocrGzip.warningKiB * KiB, t.ocrGzip.failKiB * KiB),
    directDynamic: verdictAbsolute(largestDirectDynamic.bytes, t.directDynamicGzip.warningKiB * KiB, t.directDynamicGzip.failKiB * KiB),
  }

  console.log(`[bundle-budget] entry: ${graph.entryKey} -> ${manifest[graph.entryKey].file}`)
  console.log(`[bundle-budget] graph: ${staticJsFiles.length} static / ${directDynamicJsFiles.length} direct-dynamic / ${remainingDynamicJsFiles.length} deeper-dynamic JS files (${allAppJsFiles.length} unique app JS files total)`)
  console.log('')

  reportMetric('Initial static closure JS gzip', verdicts.initialStaticClosure, initialStaticClosureBytes, t.initialStaticClosureGzip.warningKiB * KiB, t.initialStaticClosureGzip.failKiB * KiB)
  reportMetric(`Largest app JS chunk gzip (${largestChunk.file})`, verdicts.largestChunk, largestChunk.bytes, t.largestChunkGzip.warningKiB * KiB, t.largestChunkGzip.failKiB * KiB)

  const totalAbsVerdict = verdictAbsolute(totalAppJsBytes, t.totalAppJsGzip.warningKiB * KiB, t.totalAppJsGzip.failKiB * KiB)
  reportMetric('Total app JS gzip (absolute)', totalAbsVerdict, totalAppJsBytes, t.totalAppJsGzip.warningKiB * KiB, t.totalAppJsGzip.failKiB * KiB)

  const totalPctVerdict = verdictPercentVsBaseline(totalAppJsBytes, b.totalAppJsGzipBytes, t.totalAppJsGzip.warningPct, t.totalAppJsGzip.failPct)
  const pctGrowth = ((totalAppJsBytes - b.totalAppJsGzipBytes) / b.totalAppJsGzipBytes) * 100
  const pctLine = `[bundle-budget] ${VERDICT_SYMBOL[totalPctVerdict]} — Total app JS gzip (vs. baseline ${fmtKiB(b.totalAppJsGzipBytes)}): ${fmtKiB(totalAppJsBytes)} (${pctGrowth >= 0 ? '+' : ''}${pctGrowth.toFixed(1)}%, warning +${(t.totalAppJsGzip.warningPct * 100).toFixed(0)}%, fail +${(t.totalAppJsGzip.failPct * 100).toFixed(0)}%)`
  if (totalPctVerdict === 'fail') console.error(pctLine)
  else if (totalPctVerdict === 'warning') console.warn(pctLine)
  else console.log(pctLine)

  reportMetric('Total CSS gzip', verdicts.css, totalCssBytes, t.cssGzip.warningKiB * KiB, t.cssGzip.failKiB * KiB)
  reportMetric('OCR/Tesseract branch gzip', verdicts.ocr, ocrBytes, t.ocrGzip.warningKiB * KiB, t.ocrGzip.failKiB * KiB)
  reportMetric(
    `Largest direct dynamic import gzip (${largestDirectDynamic.file ?? 'none'})`,
    verdicts.directDynamic,
    largestDirectDynamic.bytes,
    t.directDynamicGzip.warningKiB * KiB,
    t.directDynamicGzip.failKiB * KiB,
  )
  console.log(`[bundle-budget] INFO — direct dynamic imports category total (${directDynamicSizes.length} chunks, informational, no threshold on the sum itself): ${fmtKiB(directDynamicTotalBytes)}`)

  const precache = estimatePwaPrecacheBytes()
  if (precache) {
    console.log(`[bundle-budget] INFO — PWA precache (independent recomputation, report-only, not yet reconciled to vite-plugin-pwa's own build-log figure): ${precache.count} files, ${fmtKiB(precache.totalBytes)}`)
  }

  const overall = combineVerdicts(...Object.values(verdicts), totalAbsVerdict, totalPctVerdict)
  console.log('')
  console.log(`[bundle-budget] OVERALL: ${VERDICT_SYMBOL[overall]}`)

  process.exit(overall === 'fail' ? 1 : 0)
}

main()
