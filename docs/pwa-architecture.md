# Moneiro — secure PWA installability: audit and architecture

**Etapa 9A — audit and architecture only. Nothing in this document has
been implemented.** No service worker, manifest, icon asset, or
dependency was added by this etapa; every item below is a plan for
Etapa 9B/9C, not a description of shipped code.

## 0. Scope of this etapa

Audit and architecture only, per the instructions that opened Etapa 9A:
zero PWA implementation, zero service worker, zero manifest, zero icon
assets, zero `npm install`, zero Supabase remote, zero Lemon Squeezy,
zero deploy/DNS, zero push. This document is the single source of truth
Etapa 9B (manifest/icons/service worker/safe caching) and Etapa 9C
(install/update/offline UX + Playwright, closing Etapa 9) will build
against.

**Why this gets its own audit before any code**: Moneiro handles
financial data through Supabase Auth/REST/RPC/Edge Functions, processes
receipt photos on-device, and redirects to Lemon Squeezy for payment. A
service worker is a same-origin, long-lived network intermediary — a
wrong caching rule doesn't just show a stale icon, it can serve one
user's cached data to another user on a shared device, replay a
financial mutation, or keep a JWT reachable after logout. This document
exists so no such rule is ever written without first being checked
against this etapa's own inventory.

## 1. Technical inventory (from a full audit of this repository)

### 1.1 Existing PWA infrastructure — none

A repo-wide, case-insensitive search for `serviceWorker`,
`navigator.serviceWorker`, `manifest.json`/`manifest.webmanifest`,
`beforeinstallprompt`, `appinstalled`, `CacheStorage`, `caches.open`,
`workbox`, `vite-plugin-pwa`, `IndexedDB`, `persistQueryClient`,
background sync, and push notifications returned **zero real matches**
anywhere in `src/`, `index.html`, `vite.config.ts`, `public/`, or
`package.json`. The only incidental hits were `manifest.json` inside the
**data-export ZIP feature** (`src/features/dataExport/exportHandler.ts`)
— an unrelated file inside a downloaded archive, not a PWA manifest.

**Confirmed absent**: `<link rel="manifest">` in `index.html`, any
`apple-touch-icon`/`apple-mobile-web-app-*` meta tag, any PNG/ICO icon in
`public/` (only `favicon.svg` exists), any `Cache-Control` directive in
`public/_headers` (only security headers are set today — see § 1.10),
any TanStack Query persister (`queryClient.ts` has no `persistQueryClient`
call), any dark-mode media query in `src/styles/tokens.css` (single
light theme only).

### 1.2 `package.json` / lockfile

Runtime deps: `@supabase/supabase-js`, `@tanstack/react-query`,
`i18next`(+`react-i18next`+`i18next-browser-languagedetector`),
`lucide-react`, `react`/`react-dom` 18.3, `react-hook-form`+`zod`,
`react-router-dom` 7.18, `tesseract.js` 7.0. Dev deps: Vite 6.0,
Vitest 3.2, Playwright 1.49, ESLint 9, TypeScript 5.7, Tailwind 3.4. **No
PWA-related package of any kind exists today.**

### 1.3 `vite.config.ts`

```ts
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': ... } },
  test: { globals: true, environment: 'jsdom', setupFiles: [...], css: true, include: [...] },
})
```

Minimal — one plugin (`@vitejs/plugin-react`), no `build.rollupOptions`,
no `publicDir`/`outDir` override (confirmed unchanged since Etapa 8B's
own audit — `public/` still copies verbatim into `dist/`). This file
doubles as the Vitest config (`test` key) — a future PWA plugin must not
interfere with that dual role.

### 1.4 `index.html`

```html
<html lang="ro">
  <head>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#f4f7fc" />
    <meta name="description" content="Moneiro" />
    <title>Moneiro</title>
  </head>
  <body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body>
</html>
```

`theme-color` is already set (`#f4f7fc`, the app's own `--color-canvas`
token, confirmed in § 1.9) — a manifest's own `theme_color`/
`background_color` should stay consistent with this existing choice, not
introduce a second, divergent value. No manifest link, no Apple meta
tags, no maskable-icon hints exist yet.

### 1.5 `public/` directory

```
public/_headers   (CSP + security headers, Etapa 7B)
public/favicon.svg
```

`favicon.svg` (32×32 viewBox, rounded-square `#1E4FD6` background, white
double-arch "m" stroke) — see § 5.2 for why this is a sufficient master
asset for every required PWA icon size.

### 1.6 `src/main.tsx`

```tsx
createRoot(container).render(<StrictMode><App /></StrictMode>)
```

No service-worker registration call exists. `App.tsx` nests
`AppProviders` → `ConfigGate` → `AuthProvider` → `ProfileLanguageSync` +
`RouterProvider`. `AuthProvider` starts its own `getSession()`/
`onAuthStateChange` bootstrap on every load, unconditionally (confirmed
unchanged since Etapa 8B's own audit) — a future SW must never try to
serve a cached response in place of that bootstrap call.

### 1.7 `src/app/routes.tsx` — full navigation surface

Public (no auth): `/`, `/pricing`, `/security`, `/contact`, `/privacy`,
`/terms`, `/refund`. Auth: `/auth/sign-in`, `/auth/sign-up`,
`/auth/forgot-password` (hidden once authenticated),
`/auth/verify-email`, `/auth/reset-password` (reachable regardless of
auth state — email links land here). Onboarding: `/onboarding`.
Protected app: `/app/today`, `/app/money*`, `/app/plans*`,
`/app/documents`, `/app/reports`, `/app/ai`, `/app/settings`,
`/app/help`. Fallback: `*` → `NotFoundPage`. `/dev/*` (18 routes) exist
**only** in dev builds (`import.meta.env.DEV`-gated) — never present in
a production build, so never reachable by an installed PWA. Full
contract in § 5.5.

### 1.8 Auth/session bootstrap and Supabase client

`src/lib/supabase/client.ts`:

```ts
createClient<Database>(url, publishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
})
```

`persistSession: true` with no custom `storage` option uses the
Supabase JS SDK's own default — browser **`localStorage`** (not a
cookie) — confirmed in Etapa 8C's own audit
(`docs/public-site-and-legal.md` § 9.1). This is the single most
security-critical fact for this etapa: **a service worker never has
direct access to `localStorage`** (different execution context, no
shared API) — so a SW *cannot itself* leak the session token by reading
storage. Its own risk surface is entirely about **caching HTTP
responses** that happen to contain authenticated data (§ 2, § 3).

### 1.9 TanStack Query configuration

`src/app/queryClient.ts`:

```ts
new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } } })
```

In-memory only — **no persister** (`persistQueryClient`/
`createSyncStoragePersister`/`createAsyncStoragePersister` — none
imported anywhere in the repo). Query cache is cleared on every reload
today; introducing a persister is explicitly **out of scope** for
9B/9C (§ 4/§ 5.6) — offline reads of financial data are not part of this
etapa's contract.

### 1.10 CSP / `public/_headers` (Etapa 7B, unchanged)

```
Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com;
  style-src 'self' 'unsafe-inline'; img-src 'self' blob:;
  connect-src 'self' https://*.supabase.co https://api.pwnedpasswords.com
    https://challenges.cloudflare.com https://cdn.jsdelivr.net https://tessdata.projectnaptha.com;
  worker-src 'self' https://cdn.jsdelivr.net; frame-src https://challenges.cloudflare.com;
  object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

No `Cache-Control` header is set today (Cloudflare Pages' own default
caching applies to static hashed assets; `index.html` is not
long-cached by default). A same-origin `<link rel="manifest">` and a
same-origin service-worker script both fall under `default-src 'self'`/
`worker-src 'self'` respectively — **confirmed no CSP change is required**
for a well-scoped, same-origin manifest + service worker (§ 5.4/§ 9).
Lemon Squeezy is deliberately **absent** from every directive — checkout/
portal are full-page navigations away from the app's own origin, so a
same-origin-scoped service worker's `fetch` handler never even sees
them (the browser leaves the SW's origin/scope entirely on that
navigation).

### 1.11 i18n lazy loading (Etapa 5A.1b→, unchanged)

`src/i18n/lazyBackend.ts` fetches each locale/namespace as its own Vite
chunk via `import.meta.glob` on demand — already a form of "load only
what's needed," conceptually compatible with a PWA precache strategy
that only precaches the CORE namespace chunks and leaves lazy ones to
runtime caching (§ 5.4). No localStorage beyond the language-preference
cache key `moneiro.language` (`src/i18n/index.ts`, confirmed in Etapa
8C's own audit).

### 1.12 Tesseract.js / OCR workers

`src/features/receipts/ocr/ocrConfig.ts` — three **static, versioned,
non-personal** asset sources: `workerPath`
(`cdn.jsdelivr.net/npm/tesseract.js@7.0.0/...`), `corePath` (WASM,
`cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0`), `langPath` (traineddata
packs, `tessdata.projectnaptha.com`). The receipt photo, its hash, the
OCR text, and any extracted value are **never** sent in these requests
(confirmed directly in the source's own doc comment, and independently
in `docs/data-lifecycle.md` § 2.4). Two plain Web Workers also exist —
`src/features/receipts/receiptImage.worker.ts`,
`src/features/reconciliation/parsers/statementParser.worker.ts` — both
pure client-side compute, no network calls of their own. These are
**Web Workers, not the Service Worker** — a future SW's `worker-src`
scope does not change how they run; they are unrelated mechanisms.

### 1.13 HIBP / Turnstile (unchanged from Etapa 8C's own audit)

`api.pwnedpasswords.com` — GET, unauthenticated, receives only a
5-character SHA-1 hash prefix (k-anonymity), returns a public breach-hash
list. `challenges.cloudflare.com` — Turnstile script + verification
iframe; the resulting token is single-use, never written to
`localStorage`/`sessionStorage`/a cookie (enforced by
`TurnstileWidget.test.tsx`'s own spy assertions, per `docs/security.md`).

### 1.14 `export-household` / `checkout-create` / `portal-link` / `delete-account`

All four are Supabase Edge Functions, all invoked exclusively via
`getSupabaseClient().functions.invoke(name, { method: 'POST', ... })`
(confirmed directly: `exportService.ts:43`, `checkoutService.ts:64,76`).
**POST is structurally uncacheable by the Cache API itself** — the spec
requires `Cache.put()`/`Cache.add()` to throw a `TypeError` for a
non-GET request (MDN, verified during this etapa — see § 4's sources).
That is a platform guarantee, not something this etapa's own SW code
needs to re-implement — but a fetch handler still must not do anything
clever with a POST (queue it, retry it, synthesize a response for it);
the contract in § 5.4/§ 2 makes "network-only, untouched passthrough"
explicit anyway, so this isn't relied on silently.

### 1.15 Existing icons/logo/brand identity

Two consistent, hand-authored SVG assets exist, both variations of the
same "double-arch lowercase m" mark:

- `public/favicon.svg` — self-contained (rounded-square `#1E4FD6`
  background + white stroke mark), works standalone as a browser-tab
  icon or, rasterized, as an app icon.
- `src/components/ui/Logo.tsx`'s `Mark` — mark-only stroke path (no
  background), colored via `currentColor`/the `--color-primary` CSS
  token, used throughout the in-app UI (header, auth pages, the new
  public-site header/footer from Etapa 8B).

Brand colors (`src/styles/tokens.css`): `--color-primary: #1E4FD6`
(exactly the favicon's background), `--color-canvas: #F4F7FC` (exactly
`index.html`'s existing `theme-color`). See § 5.2 for the icon-asset
verdict.

### 1.16 Playwright / preview infrastructure

`playwright.config.ts`: `webServer.command: 'npm run build && npm run
preview -- --port 4173'` — every existing E2E suite already runs against
a **real production build served by `vite preview`**, real Chromium
(`devices['Desktop Chrome']`), across 6 real viewports. This is exactly
the harness § 6/§ 9C's PWA tests need (real SW registration only works
against a real built, served origin — `vite dev`'s HMR server behaves
differently) — **no new preview infrastructure is needed**, only new
spec files reusing the existing `webServer`/`baseURL` config.

## 2. Data and request matrix

| Resource / request | Origin | Authenticated? | Can contain personal data? | Recommended PWA policy |
|---|---|:-:|:-:|---|
| HTML shell (`index.html`) | same-origin | No | No | Precache (network-first for the navigation itself, so a new deploy is seen promptly — see § 5.7) |
| Hashed JS/CSS chunks (`dist/assets/*-[hash].js/css`) | same-origin | No | No | Precache (Workbox's own `precacheAndRoute` — content-hashed filenames make cache-busting automatic) |
| `favicon.svg`, future PWA icons | same-origin | No | No | Precache |
| `public/_headers` | same-origin (server-read only, never fetched by the app) | — | — | N/A — not a browser-fetched resource |
| Public marketing/legal pages (`/`, `/pricing`, `/security`, `/contact`, `/privacy`, `/terms`, `/refund`) | same-origin (client-rendered route, no per-route document fetch) | No | No | Covered by the SPA shell precache — no separate policy needed |
| Supabase Auth (`*.supabase.co/auth/v1/*`) | cross-origin | Yes | Yes (session/identity) | **NEVER CACHE** — network-only passthrough |
| Supabase REST/RPC (`*.supabase.co/rest/v1/*`) | cross-origin | Yes | Yes (all financial data) | **NEVER CACHE** — network-only passthrough |
| Supabase Edge Functions — `export-household` | cross-origin | Yes | Yes (ZIP of the household's own financial data) | **NEVER CACHE** — POST, network-only; the returned ZIP must never enter Cache Storage |
| Supabase Edge Functions — `checkout-create`/`portal-link` | cross-origin | Yes | Yes (billing) | **NEVER CACHE** — POST, network-only |
| Supabase Edge Functions — `delete-account`/`account-deletion-status` | cross-origin | Yes | Yes | **NEVER CACHE** — POST, network-only |
| HIBP range API (`api.pwnedpasswords.com`) | cross-origin | No | Security-sensitive (a hash prefix, not personal data itself) | **NEVER CACHE** — a stale breach-list response is a security regression, not a convenience |
| Cloudflare Turnstile (`challenges.cloudflare.com`) | cross-origin | No | Security token (single-use) | **NEVER CACHE** — a cached challenge/token is meaningless and must never be replayed |
| Lemon Squeezy checkout/portal | cross-origin, full-page navigation only | Yes (their own session) | Billing | **Out of SW scope entirely** — a same-origin-scoped SW never sees this navigation (§ 1.10) |
| Tesseract.js worker script (`cdn.jsdelivr.net/npm/tesseract.js@…`) | cross-origin | No | No | Runtime cache OK, `StaleWhileRevalidate` (versioned URL, static, large — good caching candidate) |
| Tesseract.js WASM core (`cdn.jsdelivr.net/npm/tesseract.js-core@…`) | cross-origin | No | No | Runtime cache OK, `CacheFirst` (versioned URL — content at a given URL never changes) |
| Tesseract traineddata (`tessdata.projectnaptha.com`) | cross-origin | No | No | Runtime cache OK, `CacheFirst` (large, versioned, safe to keep) |
| `/dev/*` routes | same-origin | varies | varies (QA/dev fixtures) | N/A — never present in a production build |

**Default policy, restated as the binding rule for § 5.4**: authenticated
responses are never cached; POST requests are never intercepted for
caching (and are structurally uncacheable by the Cache API regardless,
§ 1.14); every `*.supabase.co` request is network-only, with **no**
wildcard runtime-caching rule for that origin under any circumstance;
tokens, exports, and financial data never enter Cache Storage; no
offline mechanism is permitted to queue or replay a financial mutation;
zero Background Sync for data operations; zero Push Notifications this
etapa; zero cross-user caching (enforced structurally — see § 3.2); logout
must not leave personal data reachable offline (§ 3.1/§ 5.6).

## 3. Threat model

| # | Threat | Impact | Likelihood | Control | Required test |
|---|---|---|---|---|---|
| 1 | Financial data survives logout (cached response readable after sign-out) | High — data exposure to the next person using the device | Medium, if a caching rule ever targeted `*.supabase.co` | Network-only for all Supabase requests (never cached in the first place — there is nothing to survive logout); no persister on `queryClient`/no `IndexedDB` use (§ 1.9) | Sign out, inspect Cache Storage — must contain zero API responses (§ 6) |
| 2 | A second user on the same shared device sees the first user's cached data | High | Low–Medium (shared/family computers are a realistic device class for a finance app) | Same as #1 — nothing personal is ever cached, so there is no per-user cache to bleed across accounts; the SW's own caches are static-asset-only and inherently account-agnostic | Log in as user A, then user B on the same browser profile — B must never see A's data from cache |
| 3 | An authenticated response served to the wrong account (stale cache reused across a session switch) | High | Low, given #1's network-only rule | Same root cause/control as #1 — eliminated structurally, not just mitigated | Same as #2 |
| 4 | An old service worker keeps controlling the page after a deploy | Medium — stale JS talking to a changed API/schema | Medium (the classic SW pitfall) | `skipWaiting` is **not** called automatically; new-version detection + explicit user-driven reload (§ 5.7); `clientsClaim` only after the user accepts | Deploy a new build, confirm the old SW is NOT silently replaced mid-session (§ 6) |
| 5 | An old JS bundle talks to a newer/incompatible API shape | Medium | Low–Medium | Same control as #4 — the update-notify-reload flow is precisely what prevents a stale bundle from running indefinitely | Covered by #4's own test |
| 6 | An app update is applied mid-transaction (e.g. mid account-deletion confirmation) | Medium | Low | Update is never forced; `controllerchange` reload only happens on a user-initiated action, never mid-flight of a pending request (§ 5.7) | Simulate an update arriving while a form is open — UI must not reload out from under the user |
| 7 | Cache poisoning (an attacker-controlled or corrupted response gets cached and served repeatedly) | Medium | Low (requires an existing script-injection or MITM foothold CSP already mitigates) | Precache list is build-time/content-hashed only (Workbox `precacheAndRoute` with `injectManifest`/`generateSW`'s own manifest, never a runtime-constructed URL list); no opaque cross-origin `no-cors` caching | Static analysis: precache manifest only ever contains build output paths |
| 8 | A POST request is replayed or intercepted unexpectedly | High (a replayed checkout/deletion is a real financial/data-integrity bug) | Low (Cache API rejects non-GET `put`, but a hand-written fetch handler could still mishandle a POST some other way — e.g. Background Sync) | Explicit POST passthrough in the fetch handler; zero Background Sync registered for any data mutation (§ 2) | Assert a fetch handler test: POST requests are never intercepted/queued |
| 9 | The export ZIP ends up in Cache Storage | High — a full financial-data archive persisted beyond the download | Low, given #1/#14's network-only rule (also POST, so doubly protected) | Network-only for `export-household`; never `cache.put()` on its response | Inspect Cache Storage after a real export — zero ZIP bytes present |
| 10 | An auth callback / reset-password link is served an offline/stale page instead of the real flow | High — a broken password-reset is itself a security-relevant failure, not just a UX one | Low–Medium if navigation fallback is too broad | `/auth/verify-email`/`/auth/reset-password` must resolve to a live network fetch of the real app shell, never an offline fallback page, when online; offline fallback (§ 5.6) triggers only on genuine network failure | Simulate offline + a reset-password deep link — must not silently show a generic offline page while claiming success |
| 11 | Turnstile/HIBP responses get cached | Medium — a stale CAPTCHA/breach-check is a real security regression | Low, given the explicit never-cache rule (§ 2) | Explicit denylist entries, not an implicit "everything not listed is fine" | Cache Storage inspection includes these two origins explicitly (§ 6) |
| 12 | Checkout/portal gets cached or intercepted | Medium | Very low (§ 1.10 — out of SW scope by origin) | No rule needed beyond same-origin SW scope, but documented explicitly so a future scope change is caught | A future SW `scope` change to cross-origin is structurally impossible per spec — no test needed beyond confirming `scope` stays `'/'` (same-origin) |
| 13 | Offline UI falsely implies a save/mutation succeeded | Medium — silent data loss, user believes their entry was recorded | Medium if offline handling is naive | Offline fallback is read-only messaging only ("You're offline") — no optimistic-success UI for any mutation while offline; forms must surface a real network error, not a fake success | Simulate offline + a form submit — must show a real failure, never a fake success toast |
| 14 | A compromised/over-broad-scope service worker | High (if it ever happened) | Very low — SW is same-origin by spec, `scope` is explicitly pinned to `'/'`, no third-party SW code is ever loaded | Same-origin-only by platform enforcement (§ 1.10); the SW script itself is authored/reviewed in this repo, never a third-party bundle loaded at runtime | Structural test: SW registration always uses this origin's own script path, `scope: '/'` |
| 15 | External CDN resources (Tesseract) unavailable offline | Low — OCR feature degrades, nothing security-sensitive | Medium (offline is exactly when a CDN is unreachable) | Documented, accepted degradation: OCR requires network for its first use per browser profile (runtime-cached afterward, § 2); the rest of the app functions normally offline | Confirm OCR shows a clear "needs a connection" state, not a silent failure, when the CDN is unreachable and nothing is cached yet |
| 16 | Stale legal/pricing content shown from cache | Medium — an outdated price or an un-updated legal draft banner could mislead a user | Low–Medium, since the SPA shell (which includes Pricing/Privacy/Terms/Refund) is part of the same precached bundle as everything else | Same update-notify-reload flow as #4 — a new deploy (including new pricing/legal copy) is detected and the user is prompted, never silently withheld indefinitely | Covered by #4's own test, plus a specific assertion that Pricing/legal routes are part of the same bundle (no separate, longer-lived cache) |
| 17 | Storage quota exceeded / eviction | Low | Low (the precache + a few CDN assets is small; no financial data is ever cached to grow unbounded) | Bounded by design — the never-cache rule for all financial/API data means there is no unbounded cache growth vector | Not a required test this etapa — revisit only if runtime-cached asset volume ever grows materially |
| 18 | Incognito/private browsing mode | Low | N/A | Service workers are restricted or storage is cleared on session end in private mode in most browsers (this varies by browser and is not something this app controls) — the app must simply continue to work with the SW absent/non-persistent | Confirm the app functions correctly with no SW registered at all (§ 5.6's "must degrade gracefully" requirement) |
| 19 | Installation on a shared/family device | Medium | Medium (realistic for a household finance app) | Same as #1/#2 — no cross-session data leak because nothing personal is ever cached; this is a behavioral/product question (should Moneiro warn about shared devices?) more than a PWA-architecture one, out of scope here | No new test beyond #1/#2 |
| 20 | Android/iOS/Desktop platform differences | Low–Medium (functional, not security) | High (these platforms genuinely differ) | Documented explicitly per platform in § 5.8 — iOS has no `beforeinstallprompt` (manual "Add to Home Screen" only, and historically weaker SW/storage persistence in Safari); Android/Chromium supports the full install-prompt API; Desktop Chrome/Edge support install via the omnibox | Platform-specific assertions kept separate in the test plan (§ 6), never assumed uniform |

## 4. Technology decision

### 4.1 Options compared

| | A. Hand-written native SW | B. `vite-plugin-pwa` (Workbox) | C. Other |
|---|---|---|---|
| Dependencies | Zero new | 1 new dev dependency (`vite-plugin-pwa`, itself depends on `workbox-*` packages) | N/A — no viable zero-dependency alternative that also gives manifest injection + a maintained precache-manifest generator exists for Vite today |
| Bundle size impact | Smallest possible (only what's hand-written) | Small — Workbox's generated SW is a few KB gzipped; the plugin itself is build-time only, adds nothing to the shipped app bundle | — |
| Maintenance | 100% on this project — every caching edge case (revisioning, precache-manifest diffing, update lifecycle) hand-maintained | Google-maintained (`workbox-*` is the de facto standard, used by Vite's own PWA plugin, actively maintained — last updated 2026-05-05 per this etapa's own registry check) | — |
| Security track record | Depends entirely on this project's own review discipline — a hand-written precache-manifest builder is a NEW place to introduce a caching bug | Workbox is widely audited/used at scale (Google, countless production PWAs); this project would be consuming a well-trodden path, not inventing one | — |
| Control over cache strategy | Total — every line is this repo's own | Also total, via config — `generateSW` mode covers this etapa's exact needs (precache + a small, explicit `runtimeCaching` allowlist) declaratively; `injectManifest` mode is available if a fully custom SW body is ever needed later | — |
| Vite support | N/A (no plugin integration needed) | Official Vite integration; `vite-plugin-pwa` requires Vite ≥3.1 since v0.13 (confirmed via this etapa's own source check) — this project's Vite 6.0 is well within range | — |
| Update support | Must hand-build version detection (comparing a build-id / precache-manifest hash) | Built-in: `registerType: 'prompt'` (never `'autoUpdate'` for this project — see § 5.7) gives a `needRefresh`/`updateSW()` callback pair out of the box, matching exactly the "detect, notify, user-driven reload" contract § 5.7 requires | — |
| Testability | Fully hand-testable, but also fully hand-error-prone (every precache-manifest edge case needs its own test written from scratch) | Workbox's own precache-manifest generation is itself tested upstream; this project only needs to test its OWN `runtimeCaching` allowlist and its OWN never-cache denylist (§ 6) — a smaller, more focused surface | — |
| Supply-chain risk | None (zero new dependency) | One new dependency tree, but a widely-used, actively-maintained one (Google-backed Workbox, `vite-pwa` org actively shipping as of 2026-05) — reviewed here as an explicit, accepted tradeoff, not a default | — |
| CSP impact | None automatically — but a hand-written SW makes it easy to silently introduce a caching rule that violates § 2's own policy, with no structural guardrail | None required (§ 1.10) — Workbox's `generateSW` output is a same-origin script, and `runtimeCaching` is configured explicitly by this project, not auto-discovered | — |

### 4.2 Recommendation

**B — `vite-plugin-pwa` in `generateSW` mode.** Reasoning: this project's
own stated priority (a financial app) makes "don't hand-roll security-
sensitive caching logic when a widely-audited, purpose-built library
already solves it correctly" the right default — the same reasoning this
codebase already applies elsewhere (e.g. never hand-rolling crypto,
using Supabase's own SDK rather than raw `fetch` for auth). `generateSW`
mode's declarative `runtimeCaching` array is naturally auditable against
§ 2's own matrix (each entry maps 1:1 to a matrix row), which is harder
to guarantee with hand-written `fetch` event logic. The one new
dependency is explicitly justified below, not assumed acceptable by
default.

**If this recommendation is not approved**, Option A remains viable —
the precache list and never-cache denylist in § 5.4 are written to be
implementable either way; only the mechanism changes, not the policy.

### 4.3 New dependency required

- **Name**: `vite-plugin-pwa`
- **Version verified during this etapa**: actively maintained, requires
  Vite ≥3.1 since v0.13 (this project is on Vite 6.0, well within
  range); as of 0.16.0+ it bundles Workbox 7.0.0. The *exact* pinned
  version to install is an Etapa 9B decision (re-verify the latest
  published version at that time — do not assume this etapa's own
  check stays current until then).
- **Reason**: manifest injection + Workbox-generated, declaratively-
  configured service worker, avoiding hand-written cache-strategy code
  for a financial app (§ 4.2).
- **Files that would change in 9B** (not touched by this etapa):
  `package.json`/lockfile (new devDependency), `vite.config.ts` (add
  the plugin with an explicit `manifest` object and `workbox.runtimeCaching`
  matching § 5.4 exactly), `index.html` (the plugin can auto-inject the
  manifest link, or it can stay explicit — a 9B decision), new files
  under `public/` (generated icons, § 5.2), no change to any existing
  `src/` runtime code path (auth, Supabase client, query client all stay
  exactly as audited in § 1).
- **Risks**: one new supply-chain dependency (mitigated: Google-backed,
  widely used, `generateSW` mode's output is inspectable build output,
  not a black box); Workbox's own precache-manifest revisioning must be
  verified to correctly invalidate on every deploy (a 9B test
  requirement, § 6).
- **Zero-dependency alternative**: Option A (hand-written SW) — viable,
  slower to build safely, more review burden per future caching change;
  documented as the fallback if B is not approved.

### 4.4 Official sources consulted (dates verified during this etapa)

- [MDN — Using Service Workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers) — scope, `fetch` event, caching strategies, HTTPS/same-origin restrictions.
- [web.dev — Web App Manifest](https://web.dev/learn/pwa/web-app-manifest) — required/recommended manifest fields, the `id` field's role, maskable-icon 40%-safe-zone requirement.
- Apple Developer Documentation — `apple-mobile-web-app-capable`/
  `apple-touch-icon`/status-bar meta tags for iOS home-screen web apps
  (fetched during this etapa; the live page returned only a title with
  no body content, so the values above are stated as this project's own
  standard understanding of Apple's documented tags, not a fresh quote —
  **re-verify directly against Apple's current documentation in Etapa
  9B** before finalizing the exact meta-tag set).
- [vite-plugin-pwa (GitHub)](https://github.com/vite-pwa/vite-plugin-pwa) / [npm](https://www.npmjs.com/package/vite-plugin-pwa) — Vite ≥3.1 requirement since v0.13, Workbox 7.0.0 since 0.16.0, repository activity confirmed current (last updated 2026-05-05 at time of this audit).
- [Vite PWA docs — Workbox](https://vite-pwa-org.netlify.app/workbox/) — `generateSW` vs `injectManifest` modes.
- Cache API spec behavior (`Cache.put()`/`Cache.add()` throw on non-GET requests) — standard, spec-defined platform behavior, independently confirming § 1.14/§ 2's "POST is structurally uncacheable" claim.

## 5. The PWA contract

### 5.1 Manifest

| Field | Value | Reasoning |
|---|---|---|
| `name` | `"Moneiro"` | Matches `index.html`'s existing `<title>` |
| `short_name` | `"Moneiro"` | Already ≤12 characters — no truncation risk |
| `description` | `"A calm, careful home for your household finances."` | Reuses the exact tagline already shipped (`public.footer.tagline`, Etapa 8B) — no new copy invented |
| `start_url` | `"/"` | The real, public landing page (Etapa 8B) — an authenticated user is redirected to `/app/today` by `HomeRoute` itself, so this never bypasses auth |
| `id` | `"/"` | Stable identity independent of any future `start_url` query-param change (web.dev's own documented reason for this field, § 4.4) |
| `scope` | `"/"` | Whole origin — matches the app's actual single-origin architecture; never narrower (would break navigation between public/auth/app routes) nor broader (impossible — cross-origin scope isn't a thing) |
| `display` | `"standalone"` | Standard installed-app chrome (no browser URL bar) — the common, expected choice; not `"fullscreen"` (removes system UI entirely, unnecessary here) |
| `theme_color` | `"#f4f7fc"` | **Must match** `index.html`'s existing meta tag exactly (§ 1.4) — no divergent second value |
| `background_color` | `"#f4f7fc"` | Same canvas token — splash screen matches the app's own light background, no flash-of-wrong-color |
| `orientation` | *(omitted)* | Moneiro's layouts are already responsive across the breakpoints Etapa 8B's own Playwright suite tests (desktop/tablet/phone) — forcing an orientation lock would be a regression, not an improvement |
| `lang` | `"en"` | Matches `legalConfig.primaryLegalLanguage` (Etapa 8C) — the manifest's own `lang` is a single fixed value (the manifest spec has no per-locale variant mechanism); the app's actual UI language is still user-selectable via the existing i18n system, unaffected by this field |
| `dir` | `"ltr"` | No RTL locale is offered today (only `en`/`ro`, both LTR; pseudo-RTL is a dev-only testing mechanism, never shipped) |
| `categories` | `["finance", "productivity"]` | Factual, matches the actual feature set (§ 1.7) — never `"business"`/other categories the app doesn't serve |

### 5.2 Icons

| Purpose | Size(s) | Source |
|---|---|---|
| Favicon | existing `favicon.svg` | Already shipped — no change needed, SVG favicons are already broadly supported |
| Apple touch icon | 180×180 PNG | Rasterized from `public/favicon.svg` |
| Standard app icon | 192×192, 512×512 PNG | Rasterized from `public/favicon.svg` |
| Maskable | 192×192, 512×512 PNG, `purpose: "maskable"` | Rasterized from `public/favicon.svg` **with added padding** so the existing mark sits inside the mandatory 40%-radius safe zone (web.dev, § 4.4) — the current SVG's mark already reaches close to its own edges, so a maskable variant needs a version with more surrounding transparent/background padding, not a new mark |
| Monochrome | *(not built this etapa)* | Not currently justified — no OS surface this app targets today requires a monochrome/silhouette icon variant; revisit if a future platform (e.g. a specific Android badge style) needs one |

**Verdict: no new brand asset is required.** `public/favicon.svg`
(§ 1.5/§ 1.15) is a clean, simple, vector master asset — self-contained
background + mark, already using the app's own real brand colors
(`#1E4FD6`, matching `--color-primary` exactly) — sufficient to
mechanically derive every PNG size above, including a padded maskable
variant, without inventing any new visual identity. Actual rasterization
(an image-generation step) is Etapa 9B implementation work, not this
etapa's concern.

### 5.3 Precache and runtime caching

**Precache (build-time, static files only)**: the HTML shell, every
content-hashed JS/CSS chunk, `favicon.svg`, and the new PWA icon files
— exactly what `vite-plugin-pwa`'s `generateSW` mode's own
`globPatterns` (matched against `dist/`) already targets when scoped to
`**/*.{js,css,html,svg,png,ico}` at the build-output root. **No
`dist/_headers` entry is ever precached** (it is a server-config file,
never fetched by the browser).

**Runtime caching — explicit allowlist only, matching § 2 row-for-row**:

```
{
  urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/npm\/tesseract/,
  handler: 'CacheFirst',
  options: { cacheName: 'tesseract-static', expiration: { maxEntries: 10 } },
},
{
  urlPattern: /^https:\/\/tessdata\.projectnaptha\.com\//,
  handler: 'CacheFirst',
  options: { cacheName: 'tesseract-lang', expiration: { maxEntries: 10 } },
},
```

**Everything else is `NetworkOnly`, by omission** — Workbox's own
default for any URL not matched by an explicit `runtimeCaching` entry is
to fall through to the network with no SW involvement at all (no
caching either way). This etapa deliberately does **not** add a
`NetworkOnly` entry for `*.supabase.co`/`api.pwnedpasswords.com`/
`challenges.cloudflare.com` — omission IS the policy (no rule means no
interception, which is the safest possible default and avoids ever
having to keep an explicit denylist in sync with new Supabase endpoints
Moneiro might add later). § 6's tests verify this by inspection of
Cache Storage after real use, not by trusting the config alone.

**No wildcard for `supabase.co`, ever** — stated explicitly here even
though it's already true by omission, because this is the single rule
most likely to be "helpfully" added later by someone trying to make the
app "more offline-capable" without re-reading this document first.

### 5.4 Navigation contract

| Route class | Behavior |
|---|---|
| Public pages (`/`, `/pricing`, `/security`, `/contact`, `/privacy`, `/terms`, `/refund`) | Served from the precached SPA shell; content itself is static i18n copy, no per-route document fetch (§ 1.7) |
| `/app/*` | Served from the precached shell; all actual data comes from network-only Supabase calls per § 5.3 — the SW never has an opinion about what's "inside" `/app/*`, only about the shell that renders it |
| `/auth/*` | Same shell-precache treatment; `/auth/verify-email`/`/auth/reset-password` must always attempt a live network fetch first (§ 3, threat #10) — these are the two routes where "offline fallback shown instead of the real flow" would be actively harmful, not just inconvenient |
| Onboarding | Same shell-precache treatment — no special case needed |
| `404` (`*` → `NotFoundPage`) | Same shell-precache treatment — an unmatched client-side route still renders the same precached shell; this is unrelated to a true network-level 404 |
| Offline fallback | See § 5.6 — only shown when the network genuinely fails, never in place of a route that would otherwise load fine |

### 5.5 Offline contract

- An honest, minimal message: "You're offline" (translated via the
  existing i18n system, not a hardcoded string — matching every other
  page's own convention).
- **Never** shows financial data reconstructed from Cache Storage —
  there is none to show (§ 5.3's network-only policy for all Supabase
  traffic means there is structurally nothing cached to fall back to).
- **Never** simulates a successful save/mutation while offline — any
  in-flight form submit that hits the network-only policy and fails
  offline must surface a real, honest error, exactly as it already does
  today when Supabase is unreachable for any other reason (no new
  offline-specific success path is introduced).
- What remains usable offline: the static app shell (so a
  previously-loaded page doesn't go instantly blank) and the public
  marketing/legal pages' own static copy (no login required, no live
  data needed) — everything behind `/app/*` still requires a live
  network round-trip the moment it needs real data, which is
  immediately, so in practice `/app/*` is not meaningfully "usable"
  offline beyond seeing its own static shell before an inevitable
  network-error state.

### 5.6 Update contract

- **Never** auto-applies an update mid-session
  (`vite-plugin-pwa`'s `registerType: 'prompt'`, never `'autoUpdate'` —
  the plugin's own two supported modes; `'prompt'` is the one that
  matches this contract).
- Detects a new version via Workbox's own `needRefresh` signal (a new
  service worker is installed and waiting).
- Notifies the user (a real, visible UI affordance — a toast/banner
  using the existing `ToastProvider`/`Alert` components, not a native
  `confirm()`), never a silent background swap.
- Reload happens only on explicit user action (clicking "Reload" /
  "Update now") — calling `updateSW()` at that point, never before.
- **Critical-update behavior**: this etapa does not define a forced-
  update mechanism (e.g. for a security patch that can't wait) — if that
  need arises, it is a deliberate, separately-scoped decision for a
  later etapa, not a default this document sets. The baseline is
  "notify and let the user choose," always.

### 5.7 Install contract

- **Android/Chromium**: listen for `beforeinstallprompt`, store the
  event, show the app's own install affordance (not the raw browser
  mini-infobar) at a sensible moment — never on first page load, never
  more than once per session if dismissed.
- **iOS/Safari**: `beforeinstallprompt` does not exist on iOS (confirmed
  standard iOS/Safari behavior — no programmatic install prompt API) —
  show manual "Add to Home Screen" instructions instead (Share icon →
  "Add to Home Screen"), gated behind the same non-aggressive display
  rule as Android's own prompt.
- **Desktop**: Chrome/Edge support install via the omnibox icon and/or
  the same `beforeinstallprompt` flow — no separate contract needed
  beyond what Android/Chromium already covers.
- **Already-installed / standalone detection**: `window.matchMedia('(display-mode: standalone)').matches` (or `navigator.standalone` on iOS Safari specifically) — an already-installed session must never show an install prompt again.
- **No aggressive prompting** — no full-screen interstitial, no
  repeated re-asking every session; this is a UX/product decision for
  9C to size exactly, bounded here only by "never aggressive."

### 5.8 Uninstall / cache cleanup

- Workbox's own `cleanupOutdatedCaches` (part of `generateSW`'s default
  behavior) removes precaches from a previous build the moment a new SW
  activates — no manually-maintained cache-name versioning needed.
- On `activate`, old Workbox-managed cache names (previous
  `tesseract-static`/`tesseract-lang` generations, previous precache
  revisions) are cleaned up automatically by the same mechanism.
- **Never** touches any cache/storage this SW didn't itself create —
  no clearing of `localStorage` (the Supabase session lives there,
  § 1.8), no clearing of `IndexedDB` (unused today, but not this SW's
  business if it's ever used by something else later), no blanket
  `caches.keys().then(all => all.forEach(caches.delete))` — only the
  SW's own named caches are ever touched.

## 6. Test plan for Etapa 9B/9C

- **Unit**: manifest object shape (required fields present, `theme_color`
  matches `index.html`'s meta tag exactly, `id`/`scope`/`start_url` all
  `'/'`), `runtimeCaching` config only contains the two Tesseract
  allowlist entries, no entry matches `*.supabase.co`/HIBP/Turnstile.
- **Structural**: static-analysis test reading the built SW output
  (`dist/sw.js` after a real build) asserting no cache-strategy handler
  is configured for any denylisted origin — the same "read the built
  artifact directly" pattern `src/test/securityHeaders.test.ts` already
  uses for `dist/_headers`.
- **Manifest validation**: fetch `dist/manifest.webmanifest` after a
  real build, parse it, assert every § 5.1 field.
- **Service worker registration**: a real Playwright test, against the
  real `vite preview` server (§ 1.16 — no new preview infra needed),
  confirms `navigator.serviceWorker.getRegistration()` resolves with
  `scope === origin + '/'`.
- **Precache allowlist**: confirm only build-output static files are
  precached (no `*.supabase.co` URL, no `_headers`, no source `.ts`
  file).
- **Never-cache denylist — the core security test**: after real app
  usage (sign-in, viewing `/app/today`, an export, a HIBP check, a
  Turnstile solve — all against local/mocked backends per this
  project's own standing "no real user/QA data, no remote contact"
  rule), enumerate every `Cache Storage` entry via CDP/Playwright and
  assert **zero** entries match: any Supabase response, any financial
  data shape, any JWT/session-shaped string, the export ZIP's
  `Content-Type`/size signature, HIBP, Turnstile, Lemon Squeezy.
- **POST bypass**: a fetch-event-level test (or a structural test on
  the generated SW) confirming a POST request is never routed through
  any cache-read/cache-write path.
- **Supabase network-only**: a real network-request-count test — the
  same request that would hit Supabase with the SW active must produce
  an identical real network call, never a cache hit (compare
  request counts/timing with and without the SW registered).
- **Export ZIP network-only**: same pattern, specifically for
  `export-household`'s response.
- **Auth routes**: `/auth/verify-email`/`/auth/reset-password` always
  attempt a live fetch first; only show the offline fallback on a
  genuine network failure (simulate via Playwright's own offline mode).
- **Update flow**: build twice with a deliberately different asset
  (simulating a new deploy), confirm the second SW installs as
  "waiting," confirm no auto-reload happens, confirm the notify-UI
  appears, confirm reload only happens after a simulated user click.
- **Offline fallback**: Playwright offline mode, confirm the honest
  message appears, confirm zero financial data renders, confirm no form
  shows a fake-success state.
- **Install prompt**: `beforeinstallprompt` capture/deferral logic
  (Chromium-only, per platform's own API surface).
- **iOS instructions**: render-only test confirming the manual
  instructions component renders correctly (cannot test real iOS
  install behavior in this harness — documented limitation, not
  skipped silently).
- **Standalone mode detection**: `matchMedia('(display-mode: standalone)')`
  branch unit-tested with a mocked `matchMedia`.
- **Logout / cross-account**: sign out, re-inspect Cache Storage — no
  new entries; sign in as a second (local/test) account, confirm no
  data from the first account is ever visible.
- **Playwright against a real build + preview**: every SW/install/
  offline/update test above runs against `npm run build && npm run
  preview` (§ 1.16's existing `webServer` config) — never against `vite
  dev` (HMR's own dev-server behavior is not representative of a real
  deployed SW).
- **No orphaned processes**: reuse this project's own existing
  Playwright process-cleanup discipline (already solved for the
  existing E2E suite — see the Etapa 7C.2c.1 recovery work in
  `docs/launch-roadmap.md`'s own history) — a PWA test run must
  terminate cleanly, no lingering `vite preview`/browser process.
- **Chromium DevTools/CDP**: Cache Storage inspection (the never-cache
  denylist test above) uses Playwright's own CDP session — no new
  external tool.
- **Zero remote, zero QA account**: every test in this plan runs against
  local/mocked backends only, matching this project's own standing rule
  — explicitly re-stated here since PWA testing is a new-enough surface
  that it would be easy to accidentally reach for a real `moneiro-dev`
  session "just to see a real Supabase response cached" — that must
  never happen, in a test or otherwise.
- **No Lighthouse via an implicit `npx` install**: if a Lighthouse-based
  installability/PWA-score check is ever wanted, it must be added as an
  explicit, reviewed devDependency (`npm install --save-dev
  lighthouse`/`@lhci/cli`), never invoked via a bare `npx lighthouse`
  that silently installs an unreviewed package at test-run time.

## 7. Etapizare

### Etapa 9B — Manifest, icons, service worker, safe caching
- **Scop**: implement exactly the contract in § 5.1–§ 5.4 — add
  `vite-plugin-pwa`, the manifest, the rasterized icon set (§ 5.2), and
  the `generateSW`-mode service worker with § 5.3's exact
  `runtimeCaching` allowlist and nothing beyond it.
- **Fișiere estimate**: `package.json`/lockfile (new devDependency),
  `vite.config.ts` (plugin config), `index.html` (manifest link/Apple
  meta tags if not auto-injected), new files under `public/` (icons),
  new unit/structural tests per § 6's first four bullets.
- **Dependențe**: `vite-plugin-pwa` (§ 4.3) — the only new dependency
  this whole etapa (9A+9B+9C) introduces.
- **Criterii de acceptare**: manifest validates against § 5.1 exactly;
  built SW's precache contains only static files; Cache Storage
  inspection after real app usage contains zero entries from § 2's
  never-cache list; `npm test`/`typecheck`/`lint`/`build` all pass;
  `git diff --check` clean.
- **Stop conditions**: if the built SW's own precache manifest ever
  includes anything beyond static build output, or if any
  `runtimeCaching` entry matches a denylisted origin — stop and fix
  before proceeding, never ship with a known policy violation "to fix
  later."

### Etapa 9C — Install/update/offline UX, Playwright, closing Etapa 9
- **Scop**: the user-facing install prompt (Android/desktop) and manual
  iOS instructions (§ 5.7), the update-notify UI (§ 5.6), the offline
  fallback UI (§ 5.5), and the full Playwright suite from § 6's
  install/update/offline/logout/cross-account bullets, run against a
  real build+preview.
- **Fișiere estimate**: new `src/features/pwa/` module (install-prompt
  hook/component, update-notify component, offline-fallback component),
  new i18n keys (EN/RO, matching every other feature's own convention —
  zero hardcoded visible text), new `e2e/pwa.spec.ts`.
- **Dependențe**: 9B must be complete and merged first (nothing in 9C
  can be tested without a real SW to test against).
- **Criterii de acceptare**: every § 6 test passes against a real
  build+preview; install/update/offline UX all match § 5.5/§ 5.6/§ 5.7
  exactly; EN/RO parity holds (`dictionaries.test.ts` auto-discovers the
  new namespace, matching Etapa 8B's own established pattern); zero
  regression in the existing test suite.
- **Stop conditions**: if any test in § 6's "never-cache denylist"
  bullet ever finds a disallowed entry in Cache Storage — stop
  immediately; this is the one test whose failure means the etapa
  cannot close, not just needs a follow-up.

## 8. Sources and their verification dates

All fetched/searched during this etapa (2026-08-04):

- MDN — Service Worker API, "Using Service Workers".
- web.dev — "Web App Manifest" (required/recommended fields, `id`
  field's purpose, maskable-icon 40% safe zone).
- Apple Developer Documentation — iOS home-screen web-app meta tags
  (page fetched but returned no body content this etapa; values stated
  are this project's standing understanding, flagged explicitly for
  re-verification in 9B, § 4.4).
- `vite-plugin-pwa` GitHub repository and npm listing — Vite ≥3.1
  requirement since v0.13, Workbox 7.0.0 since v0.16.0, repository
  activity confirmed current as of 2026-05-05.
- Vite PWA documentation site — `generateSW` vs `injectManifest` modes.
- Cache API spec behavior (`Cache.put()`/`add()` reject non-GET
  requests) — standard platform behavior, not project-specific.

This document makes no claim of legal/regulatory compliance (App Store/
Play Store PWA-wrapping policies, accessibility certification, or any
other external standard) — it is a security and correctness
architecture document only, matching this project's own standing rule
against unverified compliance claims (`docs/public-site-and-legal.md`
§ 9).

## 9. Acceptance criteria for Etapa 9A (this etapa)

- [x] Full technical inventory of the existing codebase for any PWA
      infrastructure — confirmed none exists.
- [x] Complete request/data matrix covering every real network origin
      this app calls, with an explicit caching policy per row.
- [x] A 20-item threat model, each with impact/likelihood/control/test.
- [x] An evidence-based technology decision (§ 4), citing current
      official sources, with the losing option's own tradeoffs stated
      honestly, not strawmanned.
- [x] A complete manifest/icon/caching/navigation/offline/update/install/
      cleanup contract (§ 5), traceable line-by-line to § 1's own
      inventory and § 2's own matrix.
- [x] A test plan for 9B/9C, including the specific Cache Storage
      inspection tests that prove (not assume) the never-cache policy
      holds.
- [x] Etapa 9B/9C scoping with explicit stop conditions.
- [x] No new brand asset required — `favicon.svg` is a sufficient
      master asset (§ 5.2); no `PWA BRAND ASSET REQUIRED` verdict.
- [ ] **Not in scope for 9A, intentionally**: any manifest file, icon
      PNG, service worker script, `npm install`, or code change of any
      kind — all deferred to 9B/9C.

## 10. Etapa 9B — implemented (recovery note)

Etapa 9B was interrupted mid-session by a Claude Desktop crash and
recovered/completed in a follow-up session, without a Claude Browser
tool. The recovered work-in-progress was audited before any further
edit (`git status`/`git diff --stat`/`git diff --check`, a full read of
every changed/new file) and found to already implement this document's
§ 5 contract in full — no reimplementation was needed, only validation.

- **Dependency**: `vite-plugin-pwa@1.3.0` exact-pinned (§ 4.3), pulling
  Workbox `7.4.1`. `npm ls`/lockfile cross-checked coherent.
- **Manifest/icons/SW config**: `vite.config.ts`'s `VitePWA(...)` block
  matches § 5.1–§ 5.4 field-for-field; six PNGs rasterized from
  `favicon.svg` via `scripts/pwa-icons/generate-icons.mjs`.
- **Never-cache proof**: re-verified against the real built
  `dist/sw.js` (structural tests in `src/features/pwa/pwaBuild.test.ts`)
  and against a real running `vite preview` (Playwright, ad-hoc
  uncommitted script, Cache Storage enumerated via `page.evaluate` —
  zero Supabase/HIBP/Turnstile/Lemon Squeezy entries in any cache).
- **Full detail, dependency-security accounting, and the "why is the
  lockfile diff so large" explanation**: `docs/security.md` § 5S.12b.
- **Acceptance criteria (§ 7's own list) — all met**: manifest validates
  exactly; built SW's precache contains only static files (86 entries,
  all real, all allowed shapes); Cache Storage inspection after real
  app usage (including an unauthenticated `/app/today` → `/auth/sign-in`
  redirect) contains zero never-cache-list entries; `npm test`
  (1810 tests, 165 files) / `npm run typecheck` / `npm run lint` /
  `npm run build` all pass; `git diff --check` clean; `npm audit`
  introduces no new high/critical (pre-existing findings only, traced to
  specific unrelated dependencies, not `vite-plugin-pwa`).
- **Still open**: Etapa 9C in full (§ 7) — this section records 9B only.

## 11. Etapa 9C — install/update/offline UX and E2E, implemented

Implements § 5.5–§ 5.7 exactly: the install affordance, the update-notify
UI, and the offline contract, plus the § 6 test plan's E2E bullets that
require a real running preview (driven by Playwright CLI only — no Claude
Browser tool was used, per this etapa's own constraint).

### Install (§ 5.7)

`src/features/pwa/installController.ts` — a module-singleton controller
mirroring `registerServiceWorker.ts`'s own pub/sub shape. Captures
`beforeinstallprompt` in memory only (never `localStorage`/
`sessionStorage` — it cannot survive a reload, matching the platform's own
single-use rule for the captured event). `promptInstall()` is guarded
against a concurrent second call (`promptPending`); the native prompt is
only ever triggered by a real click, never on mount or a timer. iOS is
detected via `computeIsIOS` (a pure, directly-testable function — iPadOS
13+ reports as "Macintosh" with touch support, the standard
disambiguator from a real Mac) and shown manual "Share → Add to Home
Screen" instructions in the existing `Modal` component (which already
provides focus trap, `Escape`, and `aria-modal` — reused, not
reimplemented). `InstallAppButton`/`InstallAppSection` render nothing at
all when installation isn't currently a real option (already installed,
or neither a captured prompt nor iOS) — placed in Settings
(`InstallAppSection`) and, discreetly, in the public site footer
(`PublicLayout`) — never force-mounted globally, never a modal nag.

### Update (§ 5.6)

`UpdateBanner.tsx` subscribes to `registerServiceWorker.ts`'s own
`subscribePwaRegistration`. Nothing renders until `needRefresh` is true.
"Update now" calls `applyPwaUpdate()` (the plugin's own
`updateSW(true)`) exactly once per click, guarded against a second click
firing a second, redundant call while one is in flight; a genuine failure
(caught, never swallowed) shows a real error and allows a retry — never a
false "it worked." "Later" dismisses locally without ever calling
`applyPwaUpdate`. `skipWaiting` is still only ever sent by the plugin's
own message-gated handler (§ 5.6, unchanged from 9B) — this UI's only job
is the one explicit click that leads to it.

### Offline (§ 5.5)

`useOnlineStatus` reacts exclusively to the browser's native `online`/
`offline` events — no polling, and structurally incapable of
misclassifying an auth/server error as "offline" (it has no code path
that observes a request's own outcome at all). `OfflineBanner` shows an
honest, translated message while offline and a brief, self-clearing
"back online" confirmation on reconnect — a single `role="status"`
region whose text swaps in place (never two competing live regions).
Existing refetch mechanisms (TanStack Query) are untouched; this banner
only informs, it never intercepts or replays a request.

### A real bug found and fixed while integrating

`registerServiceWorker.ts`'s `notify()` (9B) passed the same mutated
`state` object reference to every listener. A React `useState(setState)`
consumer — exactly what `UpdateBanner` is — sees `Object.is(prev, next)`
true for that reference and silently skips the re-render: the banner
would never have appeared even when `needRefresh` genuinely flipped true.
Fixed by snapshotting a fresh object on every `notify()` call, in both
`registerServiceWorker.ts` and the new `installController.ts` (same
pattern, same latent bug, fixed before it ever shipped). Covered by a
dedicated real-component-render test (not just a plain-callback
assertion, which is exactly what let this hide in 9B's own test suite).

### i18n (§ 5.1 pattern, new `pwa` namespace)

`pwa` is a **core** (bundled, not lazy) namespace — the offline banner
must be able to render correctly on first load, before any lazy chunk
fetch could complete, and lazy-fetching it would be actively wrong for
exactly the state it exists to report. EN/RO parity is enforced
automatically by the existing `dictionaries.test.ts` (namespace files are
auto-discovered via `import.meta.glob`, no registry to hand-maintain).

### Test coverage

- 20 unit tests for `installController.ts` (pure `computeIsIOS`/
  `computeIsStandalone` plus the full event/state machine: capture,
  accepted, dismissed, `appinstalled`, the double-prompt guard, never
  persisted to storage, listener cleanup).
- Real-component tests (`@testing-library/react`) for `InstallAppButton`
  (all 4 platform scenarios), `InstallAppSection`, `UpdateBanner` (8
  tests: available/update-now/later/reload-loop-guard/failure-is-
  retryable/listener-cleanup/accessible-status), `OfflineBanner` (7
  tests: offline/online/back-online-auto-clear/no-spurious-banner/
  server-error-not-misclassified/single-status-region/listener-cleanup).
- `e2e/pwa.spec.ts` — real browser, real build+preview, Playwright CLI
  only: manifest correctness, SW reaches `activated`, public app boots,
  unauthenticated `/app/today` → `/auth/sign-in`, offline banner
  appears/clears live, Cache Storage contains zero denylisted-origin
  entries / zero non-GET entries / zero `Authorization`-header entries,
  and every non-precache runtime cache contains only the approved
  Tesseract origins. Passes across all 6 viewport projects (60 tests).

### What could not be automated (documented, not silently skipped)

- The real native `beforeinstallprompt` dialog (Chromium's own
  installability heuristics cannot be forced from a test) and the real
  iOS "Add to Home Screen" flow — install UX *logic* is fully covered by
  the component suite; the actual native dialog requires manual
  verification on a real device.
- The full update flow (`needRefresh` → click → single reload) requires
  two distinct deployed builds; this etapa's E2E only proves no update
  banner appears spuriously against a single, unchanged build. The
  banner's own click/error/retry/reload-guard logic is fully covered by
  `UpdateBanner.test.tsx` against a mocked `virtual:pwa-register`.

### Acceptance — met

`npm test` (1853 tests, 170 files) / `npm run typecheck` / `npm run
lint` / `npm run build` all pass; `git diff --check` clean; `npm audit`
introduces no new high/critical (9C added zero new dependencies); the
built `dist/sw.js` still mentions no denylisted origin, `skipWaiting`
stays message-gated, `clientsClaim` stays absent, precache is 86 entries
(unchanged from 9B); `dist/_headers` byte-identical to `public/_headers`
(untouched this etapa). Never deployed — zero remote/deploy/push contact.

**Etapa 9 as a whole is now complete locally.** Real device install
verification (Android/Chromium install prompt, iOS "Add to Home Screen")
remains a manual, human-in-the-loop step — see `docs/security.md`'s 9C
entry for the exact verdict.
