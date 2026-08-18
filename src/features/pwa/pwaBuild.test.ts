import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

/**
 * Etapa 9B — FAZA 9's own build-artifact tests. These read a REAL
 * `npm run build` output (`dist/`), never the implementation's own
 * constants — the same "inspect the real generated artifact" pattern
 * `src/test/securityHeaders.test.ts` already uses for `public/_headers`.
 * A build is expensive (~10s) so it runs exactly once, in `beforeAll`.
 *
 * IMPORTANT: every value read from `dist/` is captured inside `beforeAll`
 * (into the module-scope `let`s below), never at `describe()`-body top
 * level — `describe` callbacks run during Vitest's COLLECTION phase,
 * before any `beforeAll` hook has executed, so a `readFileSync` at that
 * point would read whatever `dist/` happened to contain from a PRIOR,
 * possibly stale build, not the one this file's own `beforeAll` produces.
 */

const root = resolve(process.cwd())
const dist = resolve(root, 'dist')

let manifest: Record<string, unknown>
let indexHtml: string
let sw: string
let precacheUrls: string[]
let headers: string
let publicHeaders: string

/**
 * Gate 9b-b.2 — the build is awaited ASYNCHRONOUSLY, never `execFileSync`.
 *
 * `execFileSync` blocks the Vitest WORKER THREAD's event loop for the whole
 * build. Vitest's worker↔main RPC (birpc) has a 60 000 ms timeout, so an
 * `onTaskUpdate` call issued around the start of that block cannot have its
 * reply processed while the thread is blocked: the timer expires and
 * `onTimeoutError` throws the moment the thread resumes, failing the RUN
 * (exit 1) while every assertion still passes.
 *
 * That is not hypothetical — it is exactly what happened, and the boundary is
 * measurable to the millisecond:
 *
 *   | context                    | build   | > 60 000 ms | RPC error |
 *   |----------------------------|---------|-------------|-----------|
 *   | this file alone (×3)       | ~39 1xx | no          | none      |
 *   | full suite minus 8 files   | 58 834  | no          | none      |
 *   | full suite (×3)            | 60 491 – 62 665 | yes | every time |
 *
 * Awaiting `execFile` keeps the loop responsive, so the reply is handled while
 * the build runs and the timer never expires — however long the build takes.
 * Nothing else changes: same command, same production env override, same
 * artifacts, same assertions, no timeout raised, no test skipped or retried.
 */
const run = promisify(execFile)

beforeAll(async () => {
  // Vitest sets NODE_ENV=test on its own process; the child `npm run build`
  // inherits that unless overridden, which makes Vite resolve a non-production
  // mode (dev-only /dev/* harness routes leak into the bundle, output stays
  // unminified) — confirmed directly during Etapa 9B by comparing a
  // manually-run build against one spawned from inside a test before this
  // override was added.
  await run('npm', ['run', 'build'], {
    cwd: root,
    shell: true,
    env: { ...process.env, NODE_ENV: 'production' },
    // The build prints its whole asset table; the 1 MB default would turn a
    // verbose-but-successful build into a spurious ENOBUFS failure.
    maxBuffer: 32 * 1024 * 1024,
  })

  manifest = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8')) as Record<string, unknown>
  indexHtml = readFileSync(join(dist, 'index.html'), 'utf8')
  sw = readFileSync(join(dist, 'sw.js'), 'utf8')
  precacheUrls = Array.from(sw.matchAll(/url:"([^"]+)"/g)).map((m) => m[1]!)
  headers = readFileSync(join(dist, '_headers'), 'utf8')
  publicHeaders = readFileSync(resolve(root, 'public/_headers'), 'utf8')
}, 120_000)

function pngDimensions(buf: Buffer): { width: number; height: number } {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

// --- 1/2. Manifest exists and every required field is correct ------------
describe('dist/manifest.webmanifest', () => {
  it('exists and is valid JSON', () => {
    expect(manifest).toBeTruthy()
  })

  it('has every required field with the exact contracted value (docs/pwa-architecture.md § 5.1)', () => {
    expect(manifest.id).toBe('/')
    expect(manifest.name).toBe('Moneiro — Personal Finance Manager')
    expect(manifest.short_name).toBe('Moneiro')
    expect(typeof manifest.description).toBe('string')
    expect((manifest.description as string).length).toBeGreaterThan(0)
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(manifest.display).toBe('standalone')
    expect(manifest.orientation).toBe('any')
    expect(manifest.lang).toBe('en')
    expect(manifest.dir).toBe('ltr')
    expect(manifest.categories).toEqual(['finance', 'productivity'])
  })

  it('theme_color and background_color match index.html\'s own meta tag exactly (never a divergent value)', () => {
    const metaMatch = /<meta name="theme-color" content="([^"]+)"/.exec(indexHtml)
    expect(metaMatch, 'theme-color meta tag not found in dist/index.html').toBeTruthy()
    expect(manifest.theme_color).toBe(metaMatch![1])
    expect(manifest.background_color).toBe(metaMatch![1])
  })

  it('never adds shortcuts, share_target, file_handlers, protocol_handlers, or screenshots', () => {
    expect(manifest).not.toHaveProperty('shortcuts')
    expect(manifest).not.toHaveProperty('share_target')
    expect(manifest).not.toHaveProperty('file_handlers')
    expect(manifest).not.toHaveProperty('protocol_handlers')
    expect(manifest).not.toHaveProperty('screenshots')
  })

  // --- 3/4. Icons exist, correct dimensions/MIME, maskable purpose -------
  it('lists exactly the 4 manifest icons, each with a real, correctly-sized, correctly-typed PNG file', () => {
    const icons = manifest.icons as Array<{ src: string; sizes: string; type: string; purpose?: string }>
    expect(icons).toHaveLength(4)
    for (const icon of icons) {
      expect(icon.type).toBe('image/png')
      const path = join(dist, icon.src)
      expect(existsSync(path), `${icon.src} does not exist in dist/`).toBe(true)
      const buf = readFileSync(path)
      expect(buf.subarray(0, 8).toString('hex'), `${icon.src} is not a valid PNG`).toBe('89504e470d0a1a0a')
      const { width, height } = pngDimensions(buf)
      const [w, h] = icon.sizes.split('x').map(Number)
      expect(`${width}x${height}`, `${icon.src} real dimensions vs manifest-declared sizes`).toBe(`${w}x${h}`)
    }
  })

  it('the two maskable icons are declared with purpose "maskable", the two regular icons are not', () => {
    const icons = manifest.icons as Array<{ src: string; purpose?: string }>
    const maskable = icons.filter((i) => i.purpose === 'maskable')
    expect(maskable).toHaveLength(2)
    expect(maskable.map((i) => i.src).sort()).toEqual(['maskable-icon-192x192.png', 'maskable-icon-512x512.png'])
    for (const icon of icons) {
      if (!maskable.includes(icon)) expect(icon.purpose).toBeUndefined()
    }
  })

  it('the 4 manifest icon PNGs are genuinely distinct raster content, not the same file renamed at different sizes', () => {
    const icons = manifest.icons as Array<{ src: string }>
    const sizes = icons.map((i) => readFileSync(join(dist, i.src)).length)
    expect(new Set(sizes).size).toBe(sizes.length)
  })

  it('apple-touch-icon.png exists, is a real 180x180 PNG, and is not part of the manifest icons array (Apple does not read it from there)', () => {
    const path = join(dist, 'apple-touch-icon.png')
    expect(existsSync(path)).toBe(true)
    const buf = readFileSync(path)
    expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect(pngDimensions(buf)).toMatchObject({ width: 180, height: 180 })
    const icons = manifest.icons as Array<{ src: string }>
    expect(icons.some((i) => i.src === 'apple-touch-icon.png')).toBe(false)
  })

  it('index.html links the manifest and the apple-touch-icon', () => {
    expect(indexHtml).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest">/)
    expect(indexHtml).toMatch(/<link rel="apple-touch-icon" href="\/apple-touch-icon\.png"/)
  })
})

// --- 5. Service worker is generated ----------------------------------------
describe('dist/sw.js — generated and non-trivial', () => {
  it('exists and is non-empty', () => {
    expect(sw.length).toBeGreaterThan(500)
  })

  it('a Workbox runtime chunk was also generated alongside it', () => {
    const files = readdirSync(dist)
    expect(files.some((f) => /^workbox-[a-z0-9]+\.js$/.test(f))).toBe(true)
  })
})

describe('dist/sw.js — precache allowlist (points 6/7/8/23)', () => {
  it('precaches a non-trivial, real set of build assets', () => {
    expect(precacheUrls.length).toBeGreaterThan(50)
  })

  it('every precached URL is a real file that exists in dist/', () => {
    for (const url of precacheUrls) {
      expect(existsSync(join(dist, url)), `precached URL ${url} has no matching file in dist/`).toBe(true)
    }
  })

  it('every precached URL matches an allowed static-asset shape — nothing under src/, no test/report/export/QA artifact', () => {
    const allowed = /^(index\.html|manifest\.webmanifest|favicon\.svg|apple-touch-icon\.png|maskable-icon-(192x192|512x512)\.png|pwa-(192x192|512x512)\.png|assets\/[^/]+\.(js|css))$/
    for (const url of precacheUrls) {
      expect(url, `unexpected precache entry shape: ${url}`).toMatch(allowed)
    }
  })

  it('contains no source map, test file, or coverage report', () => {
    for (const url of precacheUrls) {
      expect(url).not.toMatch(/\.map$/)
      expect(url).not.toMatch(/\.test\.|\.spec\./)
      expect(url).not.toMatch(/coverage/)
    }
  })

  it('precache manifest has zero duplicate URLs (each real file precached exactly once)', () => {
    expect(new Set(precacheUrls).size).toBe(precacheUrls.length)
  })

  it('no file anywhere in dist/ contains a secret-shaped string, QA-account pattern, or private key', () => {
    const wholeDist = walk(dist)
      .filter((p) => /\.(js|json|webmanifest|html)$/.test(p))
      .map((p) => readFileSync(p, 'utf8'))
      .join('\n')
    expect(wholeDist).not.toMatch(/service_role/i)
    expect(wholeDist).not.toMatch(/sb_secret_[a-zA-Z0-9]{10,}/)
    expect(wholeDist).not.toMatch(/@example\.test/)
    expect(wholeDist).not.toMatch(/moneiro-dev-qa/)
    expect(wholeDist).not.toMatch(/BEGIN (RSA |EC )?PRIVATE KEY/)
  })
})

// --- 9/10/11/12/13/14/15. The never-cache policy, proven against the real
//     generated routing code, not just the source config that produced it. -
describe('dist/sw.js — runtime-caching routes (the never-cache policy)', () => {
  it('registers exactly 2 runtime-caching routes — the Tesseract allowlist and nothing else', () => {
    const routeCalls = sw.match(/registerRoute\(/g) ?? []
    // 1 NavigationRoute (the SPA shell fallback) + 2 Tesseract CacheFirst routes.
    expect(routeCalls.length).toBe(3)
  })

  it('never mentions supabase anywhere in the built service worker (points 9/12/13 — no cache rule can exist for what is never mentioned)', () => {
    expect(sw.toLowerCase()).not.toMatch(/supabase/)
  })

  it('never mentions HIBP/pwnedpasswords (point 10)', () => {
    expect(sw.toLowerCase()).not.toMatch(/pwnedpasswords/)
  })

  it('never mentions Cloudflare Turnstile (point 10)', () => {
    expect(sw.toLowerCase()).not.toMatch(/challenges\.cloudflare/)
  })

  it('never mentions Lemon Squeezy or pay.moneiro.app (point 11)', () => {
    expect(sw.toLowerCase()).not.toMatch(/lemonsqueezy|lemon-squeezy|lmsqueezy|pay\.moneiro/)
  })

  it('the only two runtime-cached origins are the exact, approved Tesseract CDN paths (point 14), each CacheFirst and explicitly GET-only (point 13)', () => {
    expect(sw).toMatch(/"https:\/\/cdn\.jsdelivr\.net"===\w\.origin&&\w\.pathname\.startsWith\("\/npm\/tesseract"\)/)
    expect(sw).toMatch(/"https:\/\/tessdata\.projectnaptha\.com"===\w\.origin/)
    expect(sw.match(/new \w\.CacheFirst\(\{cacheName:"tesseract-static-v1"/g)?.length).toBe(1)
    expect(sw.match(/new \w\.CacheFirst\(\{cacheName:"tesseract-lang-v1"/g)?.length).toBe(1)
    // registerRoute's third argument is the HTTP method; Workbox only emits
    // it when it's not the "GET" default, so a literal `,"GET")` closing
    // each of the two Tesseract calls confirms both are GET-only, explicitly.
    expect(sw.match(/,"GET"\)/g)?.length).toBe(2)
  })

  it('no runtime-caching rule uses a bare-origin or cross-origin wildcard (point 15) — every matcher checks a real `.origin` property, never an unconstrained predicate', () => {
    const matchers = sw.match(/registerRoute\(\(\{url:\w\}\)=>[^,]+,/g) ?? []
    expect(matchers.length).toBe(2)
    for (const m of matchers) {
      expect(m).toMatch(/\.origin/)
    }
  })

  it('the export-household ZIP response can never be cached — it is a POST to *.supabase.co, doubly excluded (never mentioned + method never matched)', () => {
    expect(sw.toLowerCase()).not.toMatch(/export-household/)
  })
})

// --- 16/17/18. Lifecycle: cleanup, no forced skipWaiting, no sync/push -----
describe('dist/sw.js — lifecycle safety (points 16/17/18)', () => {
  it('cleanupOutdatedCaches is active', () => {
    expect(sw).toMatch(/cleanupOutdatedCaches\(\)/)
  })

  it('skipWaiting is never called unconditionally — only inside a message handler gated on an explicit SKIP_WAITING message (user-triggered update, never automatic)', () => {
    expect(sw).not.toMatch(/^self\.skipWaiting\(\)/m)
    expect(sw).toMatch(/"SKIP_WAITING"===\w\.data\.type&&self\.skipWaiting\(\)/)
  })

  it('clientsClaim is never called (registerType: "prompt" — a new SW never takes over already-open tabs on its own)', () => {
    expect(sw).not.toMatch(/clientsClaim\(\)/)
  })

  it('registers no Background Sync or Push event listener', () => {
    expect(sw).not.toMatch(/addEventListener\(["']sync["']/)
    expect(sw).not.toMatch(/addEventListener\(["']push["']/)
    expect(sw).not.toMatch(/addEventListener\(["']pushsubscriptionchange["']/)
  })
})

// --- 19/20. Cache-Control headers and unregressed security headers --------
describe('dist/_headers — PWA cache policy and unregressed security headers (points 19/20)', () => {
  it('is byte-identical to public/_headers (Vite copies public/ verbatim)', () => {
    expect(headers).toBe(publicHeaders)
  })

  it('sw.js, workbox runtime, manifest, and index.html all revalidate (Cache-Control: no-cache) rather than being long-cached', () => {
    for (const path of ['/sw.js', '/workbox-*.js', '/manifest.webmanifest', '/index.html']) {
      const block = new RegExp(`${path.replace(/[*]/g, '\\*')}\\n\\s*Cache-Control: no-cache`)
      expect(headers, `no "Cache-Control: no-cache" block for ${path}`).toMatch(block)
    }
  })

  it('content-hashed dist/assets/* is cached as long-lived and immutable', () => {
    expect(headers).toMatch(/\/assets\/\*\n\s*Cache-Control: public, max-age=31536000, immutable/)
  })

  it('every icon has its own revalidating (not immutable) cache policy — filenames are fixed, not content-hashed', () => {
    for (const icon of [
      '/favicon.svg',
      '/apple-touch-icon.png',
      '/pwa-192x192.png',
      '/pwa-512x512.png',
      '/maskable-icon-192x192.png',
      '/maskable-icon-512x512.png',
    ]) {
      const block = new RegExp(`${icon.replace(/\./g, '\\.')}\\n\\s*Cache-Control: public, max-age=86400, must-revalidate`)
      expect(headers, `no matching Cache-Control block for ${icon}`).toMatch(block)
    }
  })

  it('the original CSP and every other security header are still present, unmodified in value', () => {
    expect(headers).toMatch(
      /Content-Security-Policy: default-src 'self'; script-src 'self' https:\/\/challenges\.cloudflare\.com; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; connect-src 'self' https:\/\/\*\.supabase\.co https:\/\/api\.pwnedpasswords\.com https:\/\/challenges\.cloudflare\.com https:\/\/cdn\.jsdelivr\.net https:\/\/tessdata\.projectnaptha\.com; worker-src 'self' https:\/\/cdn\.jsdelivr\.net; frame-src https:\/\/challenges\.cloudflare\.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'/,
    )
    expect(headers).toMatch(/X-Content-Type-Options: nosniff/)
    expect(headers).toMatch(/Strict-Transport-Security: max-age=63072000; includeSubDomains/)
    expect(headers).toMatch(/X-Frame-Options: DENY/)
  })

  it('connect-src still has exactly the same 6 origins — no new origin was introduced by this etapa', () => {
    const cspLine = /Content-Security-Policy:[^\n]+/.exec(headers)![0]
    const connectSrc = /connect-src ([^;]+);/.exec(cspLine)![1]!.trim().split(/\s+/)
    expect(connectSrc).toHaveLength(6)
  })
})
