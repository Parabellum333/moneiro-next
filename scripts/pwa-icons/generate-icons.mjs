#!/usr/bin/env node
/**
 * Etapa 9B — rasterizes public/favicon.svg (the existing brand master
 * asset) and scripts/pwa-icons/maskable-source.svg (its safe-zone-padded
 * derivative, see that file's own doc comment) into every PNG size the
 * manifest needs. Uses Playwright's already-installed Chromium (an
 * existing devDependency, already used for e2e/) — no new graphics
 * library, no external rasterization service, per this etapa's own
 * "zero new dependency beyond vite-plugin-pwa" constraint.
 *
 * One-off/regeneration tool, not part of the build — run manually:
 *   node scripts/pwa-icons/generate-icons.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { chromium } from 'playwright'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '../..')

const faviconSvg = readFileSync(resolve(root, 'public/favicon.svg'), 'utf8')
const maskableSvg = readFileSync(resolve(__dirname, 'maskable-source.svg'), 'utf8')

/** @type {Array<{ file: string, size: number, svg: string }>} */
const targets = [
  { file: 'public/apple-touch-icon.png', size: 180, svg: faviconSvg },
  { file: 'public/pwa-192x192.png', size: 192, svg: faviconSvg },
  { file: 'public/pwa-512x512.png', size: 512, svg: faviconSvg },
  { file: 'public/maskable-icon-192x192.png', size: 192, svg: maskableSvg },
  { file: 'public/maskable-icon-512x512.png', size: 512, svg: maskableSvg },
]

function pageHtml(svg, size) {
  // A zero-margin page exactly `size`×`size`, the SVG stretched to fill it
  // via its own viewBox (both source SVGs are already square) — screenshot
  // at deviceScaleFactor 1 then yields a pixel-exact size×size PNG.
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:transparent}
    svg{display:block;width:${size}px;height:${size}px}
  </style></head><body>${svg}</body></html>`
}

async function main() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 })
    for (const { file, size, svg } of targets) {
      await page.setViewportSize({ width: size, height: size })
      await page.setContent(pageHtml(svg, size))
      const outPath = resolve(root, file)
      await page.screenshot({ path: outPath, omitBackground: true })
      console.log(`wrote ${file} (${size}x${size})`)
    }
  } finally {
    await browser.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
