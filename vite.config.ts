import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath, URL } from 'node:url'

// Etapa 9B — manifest/icons/service-worker contract defined in
// docs/pwa-architecture.md § 5. Every value below is traceable to that
// document; do not add a runtimeCaching entry, a shortcut, or a manifest
// field without first re-reading it — this is a financial app, and the
// binding rule is "no caching rule for *.supabase.co / HIBP / Turnstile /
// Lemon Squeezy, ever" (§ 2/§ 5.3), enforced here by simply never writing
// one, not by an allowlist that has to remember to exclude them.
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // generateSW (not injectManifest) per docs/pwa-architecture.md § 4.2 —
      // no custom SW body is needed; every requirement is expressible
      // declaratively.
      strategies: 'generateSW',
      // 'prompt', never 'autoUpdate' — docs/pwa-architecture.md § 5.6: an
      // update is detected and the user is notified, never auto-applied
      // mid-session. This also means Workbox's own skipWaiting/clientsClaim
      // stay at their 'prompt'-mode default (false) — a new SW installs and
      // waits; it does not take over already-open tabs on its own. The
      // actual notify/reload UI is Etapa 9C's own scope, not this one — see
      // src/features/pwa/registerServiceWorker.ts for the contract this
      // etapa exposes for it to consume.
      registerType: 'prompt',
      // This project registers the service worker itself, via
      // src/features/pwa/registerServiceWorker.ts (using the plugin's own
      // `virtual:pwa-register` module) — never the plugin's auto-injected
      // <script> tag. Exactly one registration mechanism, not two.
      injectRegister: null,
      manifest: {
        id: '/',
        name: 'Moneiro — Personal Finance Manager',
        short_name: 'Moneiro',
        // The exact tagline already shipped (public.footer.tagline,
        // Etapa 8B) — no new copy invented. The manifest has no per-locale
        // mechanism (a single fixed `lang`, below), so this stays English
        // regardless of the UI's own selected language.
        description: 'A calm, careful home for your household finances.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // Must match index.html's own <meta name="theme-color"> and
        // --color-canvas exactly (docs/pwa-architecture.md § 5.1) — never a
        // second, divergent value.
        theme_color: '#f4f7fc',
        background_color: '#f4f7fc',
        orientation: 'any',
        lang: 'en',
        dir: 'ltr',
        categories: ['finance', 'productivity'],
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Deliberately NOT added: shortcuts, share_target, file_handlers,
        // protocol_handlers, push permissions, screenshots — none are
        // justified for this etapa's scope (docs/pwa-architecture.md § 5.1
        // never proposed them either).
      },
      // Only apple-touch-icon.png needs this: it's the one static asset
      // that is neither matched by `globPatterns` below (`.png` is
      // deliberately excluded, see that option's own comment) nor
      // auto-precached the way the manifest's own `icons` array entries
      // are (vite-plugin-pwa ensures every manifest icon plus
      // manifest.webmanifest itself is precached automatically,
      // independent of globPatterns — confirmed against a real build
      // during this etapa: including `.png`/`.webmanifest` in
      // globPatterns as well produced a duplicate precache entry for
      // each, not an additional file).
      includeAssets: ['apple-touch-icon.png'],
      workbox: {
        // Static build output only — HTML shell, hashed JS/CSS, favicon,
        // apple-touch-icon (via includeAssets above). The manifest and
        // every icon it references are precached automatically by the
        // plugin itself (see includeAssets' own comment for why `.png`/
        // `.webmanifest` are deliberately absent from this list — they'd
        // duplicate, not add, an entry). Nothing under src/, no test
        // files, no source maps (this build never emits any — `vite
        // build`'s own default is sourcemap: false, unchanged by this
        // etapa), no report/export/QA artifact (none of those are ever
        // written under dist/ in the first place).
        globPatterns: ['**/*.{js,css,html,ico,svg}'],
        // Defensive/explicit even though this build never produces one —
        // documents the intent rather than relying on globPatterns' own
        // extension list alone.
        globIgnores: ['**/*.map'],
        // An intentional ceiling, not the (also-sufficient) 2 MiB default
        // left unexamined: the largest real chunk today is
        // dist/assets/index-*.js at ~858 KiB (confirmed against a real
        // build during this etapa). 3 MiB leaves real headroom for organic
        // growth while still acting as a genuine guardrail — generateSW
        // throws at build time if any matched file ever exceeds this,
        // which is a deliberate forcing function against unbounded bundle
        // growth, not just a number to raise if it's ever hit.
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // Client-side (React Router) routes all resolve to this same
        // precached shell — the SPA-navigation pattern, not a distinct
        // "offline page" (Etapa 9C designs the actual offline UI inside the
        // app itself, not as a second static document).
        navigateFallback: 'index.html',
        // Defensive only: `/dev/*` routes are DEV-only
        // (`import.meta.env.DEV`-gated, docs/pwa-architecture.md § 1.7) and
        // never exist in a production build, so this can never actually
        // match anything today — kept explicit so that stays true even if
        // the dev-gate ever changes, rather than relying on it silently.
        navigateFallbackDenylist: [/^\/dev\//],
        cleanupOutdatedCaches: true,
        // Every request not matched by runtimeCaching below falls through
        // to the network with NO service-worker involvement at all — this
        // is Workbox's own default, and it is the binding policy, not an
        // oversight: *.supabase.co (Auth/REST/RPC/every Edge Function),
        // api.pwnedpasswords.com, challenges.cloudflare.com, and Lemon
        // Squeezy/pay.moneiro.app all stay uncached BY OMISSION — no
        // denylist entry exists for them because none is needed, and a
        // denylist would have to be kept in sync with every new endpoint
        // this app might ever add. Do not "helpfully" add a catch-all rule
        // here later without re-reading docs/pwa-architecture.md § 2 first.
        runtimeCaching: [
          {
            // cdn.jsdelivr.net serves other npm packages too — this
            // pattern matches only the two Tesseract.js package paths
            // actually used (src/features/receipts/ocr/ocrConfig.ts),
            // never a bare-origin wildcard.
            urlPattern: ({ url }) =>
              url.origin === 'https://cdn.jsdelivr.net' && url.pathname.startsWith('/npm/tesseract'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'tesseract-static-v1',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 30 },
              // Confirmed via a real header check during this etapa: both
              // Tesseract CDN origins send `Access-Control-Allow-Origin: *`,
              // so these are always real, visible 200 responses — never
              // opaque (status 0). Deliberately NOT including 0 here: an
              // opaque response's size/success can't be verified, and
              // accepting one unconditionally is a known caching pitfall.
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://tessdata.projectnaptha.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'tesseract-lang-v1',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
      devOptions: {
        // Never register/emit a service worker for `vite dev` — this
        // project's PWA surface only ever exists in a real build (`vite
        // build` + `vite preview`, matching how every existing Playwright
        // suite already runs, docs/pwa-architecture.md § 1.16). Disabled
        // here at the plugin level, in addition to
        // registerServiceWorker.ts's own production-only guard — belt and
        // suspenders, not two competing mechanisms (the guard decides
        // *whether to call* register(); this decides whether there is
        // anything for it to register against in dev at all).
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    // Premium 1.0 Gate 4b — emits dist/.vite/manifest.json, the real
    // source->output import graph (entry, static imports, dynamic imports,
    // CSS) for scripts/checkBundleBudget.mjs to read. A build artifact only
    // (gitignored, like the rest of dist/) — does not change any runtime
    // behavior, is not precached by vite-plugin-pwa (globPatterns above only
    // matches js/css/html/ico/svg under dist's asset output, and manifest.json
    // is neither; confirmed against a real build during this gate).
    manifest: true,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: true,
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    server: {
      deps: {
        // Etapa 10C.1 — without this, i18next-browser-languagedetector is
        // treated as a stable, externalized dependency: `vi.resetModules()`
        // (used throughout src/i18n/localeFallback.test.ts to get a truly
        // fresh i18n instance per scenario) does NOT give it a fresh module
        // instance, so its own internal, one-time-memoized
        // `hasLocalStorageSupport` flag (never re-checked after the first
        // probe) leaks across every `vi.resetModules()` call in the file —
        // whatever `window.localStorage` looked like at the very first
        // probe decides it for the rest of the run, regardless of the
        // per-test stub each test installs afterwards. Inlining it makes it
        // a real part of Vitest's own module graph, so `vi.resetModules()`
        // genuinely resets it — each test's own `beforeEach`-installed
        // localStorage stub is then what the detector actually probes.
        inline: ['i18next-browser-languagedetector'],
      },
    },
  },
})
