# Security findings

## F-03 — Compromised-password protection — MITIGATED ON FREE

**Status: mitigated at the application layer only. This is NOT Supabase's
native leaked-password protection, and the Supabase advisor warning for this
finding is expected to keep firing.**

### The gap

Supabase Auth can natively reject passwords found in the HaveIBeenPwned
(HIBP) Pwned Passwords database, but that feature requires the **Pro plan**
([Supabase docs — Password security](https://supabase.com/docs/guides/auth/password-security)).
The `moneiro-dev` project is on the **Free** plan, so native leaked-password
protection is unavailable and stays off. The Supabase security advisor will
continue to report this as an open finding until either the project upgrades
to Pro and enables it, or an equivalent is enforced server-side.

### The compensating control

Since Etapa 5B.7, Moneiro checks every **newly established** password
against the HIBP Pwned Passwords range API from the browser, before calling
Supabase Auth:

- **Where**: sign-up (`SignUpPage`) and the password-reset finalization
  (`ResetPasswordPage`) — the only two screens that set a password. There is
  no separate "change password from settings" screen today.
- **Not applied to**: signing in with an existing password (`SignInPage`).
  An existing password is never re-checked or sent anywhere new — checking it
  against HIBP on every sign-in would leak a hash prefix of a password that
  was, by definition, already accepted at creation time, for no benefit.
- **How**: `src/features/auth/pwnedPasswords.ts` computes the SHA-1 of the
  candidate password locally (Web Crypto, browser-side) and sends only the
  **first 5 hex characters** of that hash to
  `https://api.pwnedpasswords.com/range/{prefix}` (k-anonymity — HIBP's own
  documented protocol). The rest of the hash never leaves the browser. The
  password, the full hash, the suffix, and the API response are never
  persisted, logged, or transmitted anywhere else.
- **Behavior**: a password found in the range blocks the sign-up/reset and
  shows a translated error. A HIBP timeout, network error, non-2xx response,
  or unparsable body **also blocks** the operation (fails closed) — the app
  never lets a password through unverified because the check couldn't run.

### Known limitations — read before beta

- **This is an application-level check, not a database- or Auth-level
  guarantee.** It runs in `onSubmit`, in the browser. Anyone who calls the
  Supabase Auth REST API directly (`POST /auth/v1/signup`,
  `PUT /auth/v1/user`, etc.), bypassing the Moneiro UI entirely, sets a
  password with **no compromised-password check at all**. Supabase's own
  server-side native protection is the only control that closes this gap
  completely — this mitigation does not.
- **The Supabase advisor warning for this finding will not disappear.** It
  checks the project's Auth configuration, not application code. Do not
  interpret a clean advisor run as this finding being resolved, and do not
  interpret this document as resolving it — it documents a partial,
  client-side compensating control.
- **Before a public beta**, re-evaluate: upgrade to Supabase Pro and enable
  native leaked-password protection, or replace this client-side check with
  an equivalent enforced server-side (e.g. a Postgres Auth hook that performs
  the same HIBP range lookup before a password is accepted, regardless of
  which client called the API).

## GHSA-qwww-vcr4-c8h2 — React Router RSC CSRF bypass — ACCEPTED RISK, TEMPORARY

**Status: a temporary, documented, and actively guarded risk acceptance. This
is NOT a fix, and the advisory is expected to keep appearing in `npm audit`.**

- **Severity**: HIGH (CVSS 7.1), per the GitHub Security Advisory.
- **Affected range**: `react-router` / `react-router-dom` `>= 7.12.0, < 8.3.0`.
- **Installed version**: `react-router-dom` (and its `react-router`
  dependency) `7.18.0` — inside the affected range.
- **The vulnerability**: "RSC Mode CSRF Bypass Allows Action Execution Before
  400 Response" — a CSRF bypass in React Router's **unstable React Server
  Components (RSC) APIs** that can let an attacker trigger a server action
  before the framework's own 400 rejection is returned.
- **Why Moneiro is not exposed**: the advisory's own text states "this only
  affects your application if you are using the unstable RSC APIs." Moneiro
  is a client-only Vite SPA using React Router's **Data Mode**
  (`createBrowserRouter`) rendered via plain `createRoot` in `src/main.tsx` —
  there is no SSR, no Framework Mode, no manual hydration, and none of the
  RSC APIs (`unstable_createCallServer`, `unstable_getRSCStream`,
  `unstable_matchRSCServerRequest`, `unstable_routeRSCServerRequest`, or any
  other `unstable_*RSC*` export) are imported or referenced anywhere in the
  codebase. There is no server action to bypass in the first place.
- **The advisory stays visible on purpose**: `npm audit --omit=dev` will
  continue to report this finding for `react-router`/`react-router-dom`. It
  is not suppressed, hidden, or configured away. Do not interpret a future
  clean-looking summary line as this being resolved — check the advisory ID.
- **The guard**: `src/app/noReactRouterRsc.test.ts` runs on every `npm run
  test` and fails the build the moment any RSC API, SSR entry file
  (`entry.rsc.*` / `entry.ssr.*` / `entry.server.*`), `react-router.config.*`,
  `hydrateRoot` call, or `@react-router/dev` dependency is introduced —
  exactly the conditions that would turn this from a theoretical,
  version-range-only finding into a real, exploitable one. If that guard ever
  fails, this risk acceptance is no longer valid and must be re-evaluated
  immediately, not worked around.
- **The real fix**: React Router `8.3.0` (first patched version). Upgrading
  from the 7.x line to 8.x is a separate, larger compatibility/modernization
  effort (a major version, beyond the v6→v7 compat layer this app already
  relies on) and is explicitly out of scope for this stage.

**This exception must be re-evaluated:**
1. before a public beta;
2. before introducing SSR, RSC, or Framework Mode to this app;
3. if a patch is released for the 7.x branch (a `7.18.x`/`7.19+` release
   that resolves GHSA-qwww-vcr4-c8h2 without requiring the 8.x jump);
4. whenever React, Vite, or React Router itself is next modernized.

## JWT and cross-user isolation — verified at the HTTP layer (5S.2)

Earlier security review work (Security Gate 5S.0) flagged that JWT
signature/expiry/claims handling could not be exercised from the pgTAP suite
and was therefore UNKNOWN. **That gap is closed** by
`security-tests/authBoundary.test.ts`, run via:

```bash
npm run test:security:auth-boundary
```

### Why this exists alongside pgTAP

pgTAP (`supabase/tests/*.test.sql`, run via `npx supabase test db`) proves RLS
*policy logic* is correct — but it does so by calling
`set_config('request.jwt.claims', ...)` directly inside a Postgres session,
which **simulates an already-verified claims object**. It never sends a real
HTTP request, never touches GoTrue or PostgREST, and can't prove anything
about JWT signature verification, expiry enforcement, or malformed-token
handling — those all happen in Auth/PostgREST, one layer above Postgres.

`authBoundary.test.ts` closes exactly that gap: every assertion is a real
`fetch()` against the local Supabase REST API (`http://127.0.0.1:54321` by
default), carrying either a real session token (obtained through the actual
Auth sign-up/sign-in flow) or a deliberately-forged token, so what's actually
being verified is GoTrue/PostgREST's own JWT handling — the layer pgTAP
cannot reach.

### What it proves (all currently passing)

- A valid session token can read only its own `profiles` row.
- User A and User B, two real ephemeral accounts created through the real
  Auth flow, are fully isolated: A cannot read or write B's `profiles` row
  and vice versa — verified by reading the row back after a write attempt,
  not just trusting an empty response array.
- Anonymous requests (no user session, just the publishable key) are refused
  both on a direct table read and on the `ensure_personal_setup` RPC.
- A structurally valid JWT signed with the wrong key is rejected (401) on
  both REST and RPC.
- A JWT correctly signed with the real local secret but with an `exp` in the
  past is rejected (401) on both REST and RPC.
- Arbitrary non-JWT text, a token missing a segment, and a token with an
  invalid base64/JSON payload segment are all rejected (401).
- A correctly-signed token missing `sub` never grants access to any user's
  data (PostgREST accepts the request; the RLS-driven query returns zero
  rows; the RPC raises `not authenticated`, surfaced as 400/`P0001`).
- A correctly-signed token missing `role` falls back to the anon Postgres
  role and is rejected (401/`42501`) exactly like a real anonymous request.

### Safety rules this suite enforces on itself

- It refuses to run at all unless the Supabase URL's host is `localhost`,
  `127.0.0.1`, or `::1` — checked before any request is made, and covered by
  its own dedicated test.
- The local API URL, anon key, service-role key, and JWT secret are obtained
  exclusively through `supabase status -o json` at runtime and held only in
  the test process's memory — never written to a file, never logged, never
  hardcoded. Negative-case tokens are signed with that same local-only secret
  using Node's built-in `crypto` (no new dependency, no app-facing JWT
  verifier — this signing code only ever runs inside this local test file).
- It runs under its own Vitest config (`vitest.security.config.ts`), never as
  part of `npm run test`, so the normal unit suite stays fully offline.
- Two ephemeral users are created per run with unique emails and are
  best-effort deleted via the admin API in `afterAll`.

This document intentionally does not include any real token, secret, or
connection string — see the suite's own inline comments for the exact
mechanics.

## Cloudflare Turnstile CAPTCHA — frontend prepared, NOT yet active (5S.3a)

**Status: frontend-only preparation. CAPTCHA is not enabled on Supabase
remote. No real site key or secret key is configured anywhere yet.**

- **What exists now**: `src/features/auth/components/TurnstileWidget.tsx`
  (direct Cloudflare script + explicit-render API, no wrapper library) is
  wired into `SignInPage`, `SignUpPage`, and `ForgotPasswordPage` (the three
  Auth flows the installed `@supabase/supabase-js` SDK confirms accept a
  `captchaToken` option — verified against
  `node_modules/@supabase/auth-js/dist/module/GoTrueClient.d.ts`, not assumed
  from docs prose). `ResetPasswordPage` (`updateUser()`) has **no**
  `captchaToken` parameter in the installed SDK at all, so CAPTCHA cannot be
  wired into password-reset finalization — this is a real API constraint, not
  an oversight.
- **Feature-gated, off by default**: `VITE_CAPTCHA_ENABLED` must be exactly
  `'true'` for any of this to activate; unset/anything else leaves every Auth
  flow byte-for-byte identical to before this stage (verified by tests). When
  enabled, a missing `VITE_TURNSTILE_SITE_KEY` fails closed — no form using
  CAPTCHA can be submitted, ever, until a site key is configured.
- **CAPTCHA is NOT active on Supabase remote.** Enabling `VITE_CAPTCHA_ENABLED`
  in this app's own `.env.local` only makes the *frontend* render a widget and
  attach a token to Auth calls — Supabase Auth itself still has to be told (in
  its own dashboard/API settings) to require and verify that token. Until that
  remote configuration happens (planned for **5S.3b**), Supabase simply
  ignores the `captchaToken` field. **Do the reverse — enabling CAPTCHA on
  Supabase remote before this frontend is deployed and configured with a real
  site key — and every sign-in, sign-up, and password-reset request will be
  rejected by Supabase, since no token would ever be attached.** Order matters:
  frontend first (this stage), remote second (5S.3b), never the other way.
- **Token handling**: the token lives only in the submitting page's React
  state, for the duration of one submit attempt. It is never written to
  `localStorage`, `sessionStorage`, a cookie, the URL, analytics, or any log —
  enforced by dedicated tests (`TurnstileWidget.test.tsx`) that spy on
  storage APIs and console output across a full solve → submit → reset
  lifecycle. The widget is reset (a fresh token requested) after every Auth
  attempt, since Turnstile tokens are single-use.
- **Future CSP note**: when Content-Security-Policy is eventually configured
  for this app (still DEFERRED — see the earlier "CSP, HSTS and clickjacking"
  finding), it will need to allow, per
  [Cloudflare's own Turnstile documentation](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/):
  `https://challenges.cloudflare.com` in `script-src` and `frame-src` (the
  widget itself renders inside an iframe from that origin), and
  `https://challenges.cloudflare.com` in `connect-src` for the widget's own
  verification calls. This is not configured yet, since no CSP exists yet at
  all.

**Not yet done, and explicitly out of scope for 5S.3a:**
- No Cloudflare Turnstile widget has been created in any Cloudflare account.
- No real site key or secret key exists anywhere in this project.
- Supabase Auth's own "Bot and Abuse Protection" setting has not been touched.
- Client-side CAPTCHA is a UX/abuse-reduction layer, not a substitute for
  rate limiting or server-side abuse controls, neither of which this stage
  adds.

Security Gate 5S is **not** complete after this stage — 5S.3b (remote
activation) and any remaining CAPTCHA/rate-limiting work follow separately.

## Cloudflare Turnstile CAPTCHA — real local Supabase enforcement proven (5S.3b)

**Status: the real chain (browser → real Cloudflare Turnstile widget → real
local Supabase Auth) is proven end-to-end against the local stack only.
`moneiro-dev` remote is untouched and still has CAPTCHA disabled — real
remote activation with a real site key is 5S.3c, not this stage.**

- **Run it**: `npm run test:e2e:captcha-local`. This is the exact command —
  it requires Docker and the Supabase CLI; it fails loudly (non-zero exit,
  no skip) if either is unavailable, rather than silently passing.
- **What it does, mechanically**: `scripts/run-captcha-local-e2e.mjs` backs
  up `supabase/config.toml`, temporarily enables `[auth.captcha]` with
  `provider = "turnstile"` and `secret = "env(SUPABASE_AUTH_CAPTCHA_SECRET)"`
  (the literal secret is never written to any tracked file — only an
  `env(...)` indirection is), restarts the local stack so GoTrue picks up the
  change (`supabase db reset --local` does **not** reload `[auth]` config;
  only a full `stop`/`start` does), runs the suite, then always restores
  `config.toml` and restarts the stack back to its normal
  (CAPTCHA-disabled) state — including on failure or interrupt (`SIGINT`/
  `SIGTERM` handlers) — so every other local-Supabase-dependent suite
  (`test:security:auth-boundary`, `supabase test db`) keeps working
  afterward.
- **Difference from the 5S.3a suite** (`npm run test:e2e:captcha`,
  `e2e-captcha/captcha.spec.ts`): 5S.3a stubs `window.turnstile` and never
  contacts Cloudflare or a real Supabase Auth instance — it verifies the
  *frontend* gating logic (widget states, token wiring, reset-after-attempt)
  cheaply and deterministically. 5S.3b (`e2e-captcha-local/captchaLocal.spec.ts`)
  never intercepts the Cloudflare Turnstile script, the Cloudflare siteverify
  endpoint, or any local Supabase Auth endpoint — it proves the *server* side:
  that GoTrue itself, talking to the real Cloudflare siteverify API, actually
  rejects requests without a valid token and accepts a token the real widget
  produced. Both suites are necessary and neither replaces the other.
- **Only the official Cloudflare dummy keys are used**: site key
  `1x00000000000000000000AA` ("always passes", renders a real interactive
  widget) and secret key `1x0000000000000000000000000000000AA` ("always
  passes validation") — both are
  [publicly documented by Cloudflare](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
  for exactly this purpose. **These keys provide no real bot/abuse
  protection whatsoever** — they are guaranteed to succeed for any caller,
  automated or not. Their only purpose here is proving the *plumbing* (token
  reaches GoTrue, GoTrue calls Cloudflare, Cloudflare's answer is enforced)
  is wired correctly; a real, secret site/secret key pair is what would make
  that protection real, and none exists in this project yet.
- **`moneiro-dev` remote is unaffected**: this stage never touches Supabase
  remote Auth settings, remote users, or any `*.supabase.co` endpoint. The
  test spec itself refuses to run (throws before any request) if
  `VITE_SUPABASE_URL`/the Mailpit URL resolve to anything other than
  `localhost`/`127.0.0.1`/`::1` — an automatic anti-remote guard, not just a
  documentation promise. CAPTCHA remains disabled on `moneiro-dev` remote
  after this stage, exactly as before it.
- **What was proven, concretely, against the real local stack**: sign-up,
  sign-in, and forgot-password all reject requests with no `captchaToken` or
  a malformed one directly at the GoTrue REST layer (asserted via a raw
  `request.post` pre-check, independent of the UI), and all three succeed
  once the real browser-rendered widget supplies a token. Sign-in with a
  valid token but the wrong password still shows the existing neutral error
  (never mentions CAPTCHA). Forgot-password stays neutral for a
  non-existent email. A dedicated regression test confirms
  `ResetPasswordPage` (`updateUser()`) still completes a real recovery
  session with **no** `captchaToken` at all, unchanged from 5S.3a — the
  installed SDK still has no such parameter for that call, so none was
  artificially added.
- **Next step**: 5S.3c — creating a real Cloudflare Turnstile widget, and
  activating real CAPTCHA enforcement on `moneiro-dev` remote. Not done here.

## Cloudflare Turnstile CAPTCHA — active on moneiro-dev remote (5S.3c)

**Status: real Cloudflare Turnstile CAPTCHA is now enabled and enforced on
the `moneiro-dev` remote Supabase project's Auth settings. Verified 2026-07-27.**

- **Verified 2026-07-27**: a real Cloudflare Turnstile widget was created and
  wired to `moneiro-dev`'s Supabase Auth "Enable CAPTCHA protection" setting
  (Turnstile provider). This is the first stage where CAPTCHA is live against
  a real Supabase project, not just the local stack (5S.3b) or a stubbed
  widget (5S.3a).
- **Manually demonstrated against the real remote project** (real Site Key,
  real Turnstile widget, real Supabase Auth — no mocking): the Turnstile
  Managed widget produced a valid token; sign-in with that token was
  accepted and opened `/app/today`; page refresh, sign-out, and signing back
  in all continued to work; forgot-password with a solved Turnstile challenge
  sent the real recovery email; the password was changed successfully via
  that link. These are real, one-time, human-verified outcomes — not
  something an automated suite reproduces (see below for why).
- **Automatically verified** (`security-tests-remote/captchaRemoteBoundary.test.ts`,
  run via `npm run test:security:captcha-remote-boundary` with
  `ALLOW_MONEIRO_DEV_REMOTE_CAPTCHA_TEST=true`): real requests against
  `moneiro-dev` — sign-in, sign-up, and forgot-password — are all rejected
  with GoTrue's `captcha_failed` error when no `captchaToken` is supplied,
  and equally rejected when a malformed one is. Sign-in's rejection is
  asserted to never be `invalid_credentials`, proving the CAPTCHA gate runs
  before any credential check, not after. No real Turnstile token is ever
  produced or automated by this suite — only the rejection path is
  exercised; the acceptance path above was verified by hand, once, and is
  not re-run automatically (Cloudflare's real widget cannot be solved
  headlessly without defeating its own purpose).
- **Secret Key**: exists only in `moneiro-dev`'s own Supabase Auth
  configuration (the CAPTCHA provider secret field in the dashboard). It is
  not present anywhere in this repository, this document, `.env.local`, or
  any test file — the app's frontend never needs it (only GoTrue, talking to
  Cloudflare's siteverify endpoint server-side, does).
- **Site Key**: the public Turnstile site key exists only in this project's
  local `.env.local` (`VITE_TURNSTILE_SITE_KEY`) and, when this app is
  deployed, in that deployment's environment configuration. It is public by
  design (Cloudflare's own model — the site key is meant to ship in
  client-side code) but is still never printed by any test or script in this
  repo.
- **CAPTCHA is NOT yet active on production.** This stage activates CAPTCHA
  on `moneiro-dev` only. A separate, deliberate activation step (with its own
  verification) is required before any production Supabase project enforces
  it.
- **Rollback**: disable "Enable CAPTCHA protection" under Auth settings in
  the `moneiro-dev` Supabase dashboard. This is a remote dashboard toggle
  only — no code, migration, or config-file change in this repository is
  needed to roll back, and none is required to roll forward either (the
  frontend has been CAPTCHA-capable since 5S.3a).
- **Next step**: audit `moneiro-dev`'s Auth rate limits and related Auth
  settings (not yet reviewed as part of this stage) — production activation
  is explicitly out of scope until that audit and a separate go/no-go for
  production happen.
