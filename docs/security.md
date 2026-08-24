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

**Status (at the time this entry was written): frontend-only preparation.
CAPTCHA is not enabled on Supabase remote. No real site key or secret key
is configured anywhere yet.**

**Correction (Etapa 7C.2d)**: this is no longer accurate for
`moneiro-dev` — discovered during 7C.2d's real remote QA deletion test
that `signInWithPassword` genuinely requires a Turnstile token there today
(a real site key/secret are configured, `.env.local` already had a real
`VITE_TURNSTILE_SITE_KEY` for it). This entry's own historical narrative
below is left as originally written (append-only); treat any "not enabled
on remote" statement in it as describing the state at that earlier point
in time, not the current one.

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

## 5S.4a — Remote Auth baseline, manually verified

**Status: the `moneiro-dev` remote Auth configuration is documented below as a
baseline for 5S.4b. Every value in this section was manually observed by
Andrei in the Supabase Dashboard on 2026-07-27, cross-checked against this
repo's own code — it is NOT Management API evidence.** An earlier automated
attempt at this audit (read-only `GET /v1/projects/{ref}/config/auth`) was
abandoned because no CLI subcommand exposes a safe way to make that call
without extracting the Management API access token by hand — a line this
project does not cross. No screenshot, user email, user ID, CAPTCHA secret,
API key, SMTP credential, or access token is reproduced here; every value
below is either a boolean/enum toggle or a non-secret numeric setting.

- **Project**: `moneiro-dev`, ref `ulfiviabgadeeusmyovx`, **Free plan**.
- **Method**: manual Supabase Dashboard review by Andrei (Authentication
  settings pages), read out loud/typed into the task, not fetched by this
  agent through any API call. Nothing here should be cited later as "verified
  via Management API" — it wasn't.

### User signups and email/password (remote, sanitized)

| Setting | Remote value |
|---|---|
| Allow new users to sign up | ON |
| Allow manual linking | OFF |
| Allow anonymous sign-ins | OFF |
| Confirm email | ON |
| Email provider | ON |
| Secure email change | ON |
| Secure password change (recent-login reauth) | OFF |
| Require current password when updating password | ON |
| Native leaked-password protection (HIBP) | **OFF** |
| Minimum password length | **6** |
| Password requirements | lowercase + uppercase + digits + symbols |
| Email OTP length | 8 digits |
| Email OTP expiration | 3600 seconds |

**Providers**: only Email is ON. Phone, SAML, Web3, every listed OAuth
provider (Apple/Azure/Bitbucket/Discord/Facebook/Figma/GitHub/GitLab/Google/
Kakao/Keycloak/LinkedIn/Notion/Twitch/X-Twitter/Slack/Spotify/WorkOS/Zoom),
custom OAuth/OIDC providers, the OAuth Server, and OAuth Apps are all OFF/0 —
matches the app, which only ever calls `signInWithPassword`/`signUp` (see
`src/features/auth/authService.ts`; no `signInWithOAuth` call exists anywhere
in the codebase).

### CAPTCHA (remote, sanitized)

Enabled, provider Cloudflare Turnstile, secret **PRESENT** (value never
inspected or recorded) — same project already exercised end-to-end in 5S.3c
(manual real login/recovery, and automated rejection-path proof in
`security-tests-remote/captchaRemoteBoundary.test.ts`). Nothing new to add
here beyond what 5S.3c already documents.

### Refresh tokens and sessions (remote, sanitized)

| Setting | Remote value |
|---|---|
| Detect and revoke potentially compromised refresh tokens | ON |
| Refresh token reuse interval | 10 seconds |
| Single session per user | OFF (Free plan does not expose this control) |
| Session time-box | 0 / never (Free plan does not expose this control) |
| Inactivity timeout | 0 / never (Free plan does not expose this control) |
| JWT expiry | **UNKNOWN** — not exposed on the Dashboard page Andrei had
  available; not obtainable without the Management API access this stage
  explicitly avoided. |

### Rate limits (remote, sanitized) vs. this repo's local defaults

| Limit | Remote (moneiro-dev) | Local (`supabase/config.toml`) |
|---|---|---|
| Emails | 2/hour, project-wide | `email_sent = 2` |
| SMS | 30/hour | `sms_sent = 30` |
| Token refresh | 150/5 min/IP (= 1800/hour) | `token_refresh = 150` |
| Token verification | 30/5 min/IP (= 360/hour) | `token_verifications = 30` |
| Anonymous sign-ins | 30/hour/IP | `anonymous_users = 30` |
| Sign-up/sign-in | 30/5 min/IP (= 360/hour) | `sign_in_sign_ups = 30` |
| Web3 sign-up/sign-in | 30/5 min/IP | `web3 = 30` |
| IP address forwarding | OFF | n/a (local has no upstream proxy) |

Every remote rate limit Andrei observed matches this repo's local
`[auth.rate_limit]` defaults exactly — `moneiro-dev` has never been
customized away from Supabase's platform defaults. The one limit that
matters most in practice today is **emails: 2/hour**, since `moneiro-dev`
has no custom SMTP configured (see below) — this is a real, already-known
constraint on any manual testing session that signs up or resets more than
two accounts per hour.

### URL configuration (remote, sanitized) — port inventory, verified in code

| Value | Remote |
|---|---|
| Site URL | `http://localhost:5199` |
| Redirect URL | `http://localhost:5199/**` |
| Redirect URL | `http://localhost:5173/**` |

Zero external domains, zero external wildcards — both entries are
`localhost`-only, appropriate for a dev-only project on the Free plan.

**Where each port actually comes from, verified by reading the code, not
assumed:**
- **`5173`** is Vite's own unconfigured default port, and is the exact port
  `.claude/launch.json` (this session's Browser-pane dev-server launcher)
  pins: `npm run dev -- --port 5173 --strictPort`. `package.json`'s own
  `"dev": "vite"` script has no `--port` flag, so a bare `npm run dev` also
  lands on 5173 by Vite's own default. **This port is live, current, and
  used today.**
- **`5199`** does not appear anywhere in this repository's tracked
  tooling — not in any Playwright config (`playwright.config.ts` → 4173,
  `playwright.captcha.config.ts` → 4174, `playwright.captcha-local.config.ts`
  → 4175, `playwright.dev-auth.config.ts` → 5183), not in `package.json`, not
  in `.claude/launch.json`, not in `supabase/config.toml` (whose own local
  `site_url` is `http://127.0.0.1:3000`, a fourth, also-unrelated value). A
  repo-wide search for the literal string `5199` returns exactly one
  unrelated hit (a numeric assertion in
  `src/features/finance/savingsCalculations.test.ts`, a savings-balance test
  value that has nothing to do with ports). **This makes `5199` look like a
  stale/manual value with no corresponding tooling in the current
  codebase** — candidate for removal or explanation in 5S.4b, not removed
  here.
- `authService.ts`'s `redirectTo()` builds every Auth redirect
  (`/auth/verify-email`, `/auth/reset-password`) from
  `window.location.origin` at request time — so whichever port the browser
  actually happens to be on is what gets sent to Supabase, and that value
  must already be present in the allow-list above (with wildcard
  `/**`) or GoTrue rejects the redirect. The registered wildcards cover
  5173 and 5199 but not 4173/4174/4175/5183 (the Playwright suites' ports)
  — those suites never rely on a real emailed redirect link completing in a
  real browser against `moneiro-dev` (5S.3b/dev-auth run against the LOCAL
  stack, whose own `site_url`/`additional_redirect_urls` are patched
  separately by `scripts/run-captcha-local-e2e.mjs`; nothing in this repo's
  test suites sends a real link through `moneiro-dev` remote). PKCE
  (`flowType: 'pkce'` in `src/lib/supabase/client.ts`) requires the redirect
  actually used to match the allow-list and the `code_verifier` to still be
  present in the same browser that started the flow — both already proven
  working end-to-end in 5S.3c's manual verification.

### SMTP (remote, sanitized)

Custom SMTP: **OFF** — `moneiro-dev` uses Supabase's own default email
provider, capped at the 2 emails/hour limit above. The app sends exactly two
kinds of Supabase-triggered emails today, confirmed by reading the code:
sign-up confirmation (`authService.signUp` →
`emailRedirectTo: redirectTo('/auth/verify-email')`) and password recovery
(`authService.requestPasswordReset` →
`redirectTo: redirectTo('/auth/reset-password')`). There is no email-change
flow in the app at all (no `updateUser({ email })` call anywhere in
`src/features/settings` or `src/features/auth`), so "Secure email change: ON"
is a forward-configured, currently-unexercised setting, not something any
existing screen depends on.

### MFA — Dashboard capability vs. actual Moneiro implementation

**These are two entirely different things and must not be conflated:**

- **Dashboard MFA capability (project-level, `moneiro-dev`)**: TOTP/App
  Authenticator enrollment is **ENABLED** (max 10 factors/user), Phone/SMS
  MFA is disabled (requires Pro), and "Limit duration of AAL1 sessions" is
  ON — a user who *has* an enrolled MFA factor must verify it within 15
  minutes of signing in. This is a *capability the project allows*, set at
  the Supabase project level.
- **Actual Moneiro implementation**: **NOT IMPLEMENTED.** A repo-wide search
  for every MFA entry point in the installed `@supabase/supabase-js` SDK —
  `auth.mfa.enroll`, `auth.mfa.challenge`, `auth.mfa.verify`,
  `auth.mfa.unenroll`, `auth.mfa.listFactors`,
  `auth.mfa.getAuthenticatorAssuranceLevel`, and any reference to `aal1`/
  `aal2` — returns **zero matches** anywhere in `src/`. Moneiro has no
  enrollment UI, no challenge/verify step in the sign-in flow, and no way for
  a user to add or remove a factor. Because "Limit duration of AAL1
  sessions" only affects a user who already has a factor enrolled, and no
  Moneiro user can ever enroll one through the app today, this setting is
  currently inert in practice — but it is real project configuration, not a
  hypothetical, and becomes immediately relevant the day MFA UI is built.
- **Password change vs. password recovery**: Moneiro has exactly one
  password-change mechanism today — the emailed-link recovery flow
  (`ForgotPasswordPage` → email → `ResetPasswordPage` →
  `authService.updatePassword` → `auth.updateUser({ password })`, with no
  `captchaToken` parameter, unchanged since 5S.3a/5S.3b/5S.3c). There is no
  separate "change password while signed in" screen anywhere in
  `src/features/settings`. Whether the remote's "Require current password
  when updating password" toggle (no corresponding field found in this
  repo's local `supabase/config.toml` schema — only `secure_password_change`
  exists there, `= false` locally) interacts with the recovery-session-based
  `updateUser()` call is unverified against a same-day API reference for
  that exact field; it has not broken anything observed so far (5S.3c's
  manual recovery-then-password-change was verified successful the same
  day), but must be explicitly re-checked before any authenticated
  change-password screen is ever built.
- **Recovery-session gate on `ResetPasswordPage` (5S.4c.2)**: because
  `updateUser({ password })` acts on whatever session is active, the
  new-password form is now rendered ONLY when the session originated from a
  `PASSWORD_RECOVERY` event (`AuthProvider`'s `isRecovery` flag). An ordinary
  authenticated session that merely navigates to `/auth/reset-password` — like
  a signed-out visitor — gets the neutral "request a new link" panel, never the
  form, so a normal session can no longer silently rewrite its own password
  through this screen. The gate is non-navigating on purpose: auth-js dispatches
  `PASSWORD_RECOVERY` on a `setTimeout(…, 0)` after `getSession()` resolves, so
  a real recovery session momentarily renders as plain `authenticated` before
  the event lands — redirecting on that frame would abort the legitimate flow.
  Covered by unit tests (`ResetPasswordPage.test.tsx` — recovery-session gate)
  and by real local-Supabase E2E: a normal session is blocked
  (`e2e-dev-auth/authTransition.spec.ts`) while the genuine PKCE recovery still
  reaches the form (`e2e-captcha-local/captchaLocal.spec.ts`).

### Client-side password rules vs. remote policy — gap closed by 5S.4b.1

**Status: CLOSED.** Until this stage, `src/features/auth/validation.ts`'s
`newPassword` schema enforced only `min(8)`/`max(72)` — no uppercase/
lowercase/digit/symbol check, and no client-side message described those
requirements, even though the remote project's complexity requirement
(lowercase + uppercase + digits + symbols, see the table above) was already
active. A password that was 8+ characters but, say, all-lowercase passed
client validation, got submitted, and was rejected by GoTrue server-side as
`weak_password` — the user only learned the real reason from a generic
message, never proactively.

**What 5S.4b.1 changed**: `newPassword` now enforces, client-side, exactly
the remote's already-active complexity policy — at least one lowercase
letter, one uppercase letter, one digit, and one symbol from the exact
character set Supabase Auth's `lower_upper_letters_digits_symbols` option
accepts (`src/features/auth/validation.ts`'s `SUPABASE_SYMBOL` regex) — on
top of the existing 8–72 length bounds. This is scoped to the two screens
that establish a **new** password, `SignUpPage` and `ResetPasswordPage`
(both consume `newPassword` via `signUpSchema`/`resetPasswordSchema`);
`signInSchema` is untouched, so an existing user's password — however it was
originally chosen — is never re-validated against this policy at sign-in.
The requirements are now shown as visible hint text (via `PasswordInput`'s
`hint` prop) under both fields, in English and Romanian
(`auth:validation.passwordRequirements`), and are checked before the HIBP
range-API call and before Supabase Auth is ever contacted — a structurally
invalid password now never reaches either. See `src/features/auth/
validation.test.ts`, `SignUpPage.test.tsx`, `ResetPasswordPage.test.tsx`,
`SignInPage.test.tsx`, and `e2e/password-security.spec.ts` for the test
coverage proving each of these claims.

**What did NOT change**: the remote project's own configuration was not
touched by this stage. Remote `minimum_password_length` stays at **6**
(raising it to 8 is 5S.4b.2, tracked below); remote complexity was already
on and is unmodified; native (Pro-only) leaked-password protection remains
OFF on the Free plan, compensated client-side exactly as documented in F-03
above; the `5199` vs `5173` Site URL/redirect discrepancy remains
unclarified and untouched; SMTP and MFA remain out of scope, tracked in
their own deferred items below.

### Classification for 5S.4b

**5S.4b.1 — DONE** (this stage, client-side only, no remote change): align
client-side password validation with the remote's already-active complexity
requirement (lowercase+uppercase+digit+symbol) and show the requirements
in EN+RO before submit — see "gap closed by 5S.4b.1" above.

**5S.4b.2 CANDIDATE** (safe, scoped, no beta/production blockers, remote
dashboard change — not made by this stage):
- Raise remote `minimum_password_length` from 6 to 8, matching the client's
  existing rule (removes the theoretical gap where a direct API call could
  set a 6–7 character password the UI would never allow).

**ALSO STILL OPEN** (unrelated to password complexity, unchanged by 5S.4b.1):
- Investigate and resolve the `5199` vs `5173` Site URL/redirect
  discrepancy — confirm with Andrei whether `5199` is a stale manual value
  to remove, or a real workflow this document is missing, then update the
  Dashboard allow-list to match only real, currently-used ports.
- Re-verify "Require current password when updating password" against
  current Supabase Auth API docs before any authenticated change-password
  screen is built (not urgent today — no such screen exists).

**DEFERRED BEFORE CLOSED BETA:**
- Custom SMTP and a real sending domain (removes the 2 emails/hour ceiling
  and improves deliverability/trust).
- The real beta domain and its exact (non-localhost) redirect URLs.
- Removing every `localhost` redirect entry once a real beta/production
  Supabase project exists — `moneiro-dev` itself can keep them, since it is
  dev-only by design.
- A full TOTP MFA user-facing implementation, if and when approved as a
  product requirement (enroll/challenge/verify/unenroll UI — none exists
  today).
- MFA on every external administrative account this project depends on
  (Supabase organization, Cloudflare, the Git/code hosting provider) — see
  below, none of these are verifiable through Auth configuration.
- Re-evaluating a Supabase Pro upgrade for native HIBP leaked-password
  protection and session controls (time-box/inactivity/single-session),
  none of which Free exposes.

**KNOWN/ACCEPTED FOR DEVELOPMENT** (not a defect, not something to "fix" on
`moneiro-dev` right now):
- Default Supabase SMTP, 2 emails/hour — acceptable for a dev-only project
  with a handful of manual testers.
- Native leaked-password protection OFF (Free-plan limitation) — compensated
  client-side by the HIBP range-API check documented in F-03 above; that
  compensating control's own documented limitations still apply unchanged.
- Session time-box / inactivity timeout / single-session-per-user all
  unavailable on Free — accepted for now, revisit with any Pro upgrade
  decision.
- JWT expiry is UNKNOWN for `moneiro-dev` — not a claim that it's wrong, just
  that it was not observable through the Dashboard page available for this
  audit, and the Management API path to read it was deliberately not taken.
- `localhost` redirect URLs on `moneiro-dev` are correct and expected for a
  dev-only project — not a finding, not something to remove here.

### External administrative MFA — MANUAL, not verifiable through Auth config

None of the following can be checked through Supabase Auth settings and were
**not assumed to be enabled**:
- MFA on the Supabase account/organization that owns `moneiro-dev` —
  **MANUAL**: verify in the Supabase Dashboard under
  Organization/Account → Security settings.
- MFA on the Cloudflare account backing the Turnstile widget — **MANUAL**:
  verify at the Cloudflare dashboard, My Profile → Authentication.
- MFA on the Git/code-hosting provider account for this repository —
  **MANUAL**: verify in that provider's own account security settings.

### UNKNOWN / MANUAL fields, summarized

- JWT expiry (remote) — **UNKNOWN**, not exposed by the Dashboard page
  available; Management API access was deliberately not used to obtain it.
- Whether "Require current password when updating password" affects a
  recovery-session `updateUser()` call — **UNKNOWN**, not cross-checked
  against a same-day authoritative API reference for that specific toggle.
- Supabase org/account MFA, Cloudflare account MFA, Git/code-hosting account
  MFA — all **MANUAL**, external to this project's configuration entirely.

**Method note, stated plainly for anyone reading this later**: every value
above came from Andrei manually reading the Supabase Dashboard on
2026-07-27 and relaying it into this audit — it is not, and must never be
cited as, output from an automated Management API call. The automated
read-only path (5S.4a's first attempt) remains blocked for the same reason
documented then: no CLI subcommand exposes a safe way to read remote Auth
config without manually extracting the Management API access token, which
this project's process does not do.

## 5S.4b.2 — Remote Auth hardening applied, manually verified — CLOSED

**Status: DONE.** The remote Dashboard changes classified as the "5S.4b.2
CANDIDATE" above (raise `minimum_password_length` 6 → 8) plus the previously
"ALSO STILL OPEN" `5199`-vs-`5173` URL discrepancy have both been applied and
closed. **Every value in this section was applied manually by Andrei in the
Supabase Dashboard for `moneiro-dev` (ref `ulfiviabgadeeusmyovx`) and verified
from screenshots Andrei captured and provided manually to this stage.** As in
5S.4a, this is NOT Management API evidence — no automated read/write of remote
Auth config was performed by this agent. No screenshot image, local file path,
user email, user ID, CAPTCHA secret, API key, SMTP credential, or access token
is reproduced here; every value below is a non-secret numeric/enum/URL setting
transcribed from Andrei's manual verification.

### What changed on the remote (moneiro-dev), sanitized

| Setting | Before (5S.4a baseline) | After (5S.4b.2) |
|---|---|---|
| Minimum password length | `6` | **`8`** |
| Password requirements (complexity) | lowercase + uppercase + digits + symbols | **unchanged** — lowercase + uppercase + digits + symbols |
| Site URL | `http://localhost:5199` | **`http://localhost:5173`** |
| Redirect URL `http://localhost:5173/**` | present | **kept** |
| Redirect URL `http://localhost:5199/**` | present | **removed** |

- **Minimum password length 8** now matches the client-side `newPassword`
  rule aligned in 5S.4b.1 (`src/features/auth/validation.ts`, `min(8)`), closing
  the theoretical gap where a direct API call could have set a 6–7 character
  password the UI would never allow.
- **Complexity requirement was not touched** — it was already active
  (lowercase + uppercase + digits + symbols) and remains exactly as documented
  in the 5S.4a baseline table and mirrored client-side by 5S.4b.1.
- **Site URL is now `http://localhost:5173`**, the live Vite/dev-server port
  this repo actually uses (`.claude/launch.json` pins `--port 5173`; a bare
  `npm run dev` also lands on 5173 by Vite's default — see the 5S.4a "port
  inventory" analysis above). The stale `5199` value, which had **no**
  corresponding tooling anywhere in this repository, has been eliminated: its
  redirect wildcard `http://localhost:5199/**` was removed and it is no longer
  the Site URL. This **resolves the `5199`-vs-`5173` discrepancy** that 5S.4a
  left tracked under "ALSO STILL OPEN".
- **`http://localhost:5173/**` redirect wildcard was preserved**, so the
  PKCE redirect flow (`authService.redirectTo()` built from
  `window.location.origin`; `flowType: 'pkce'`) continues to match the
  allow-list for the port the app actually runs on — no regression to the
  sign-up-confirmation or password-recovery email redirect paths.
- **Saved and reloaded**: Andrei saved each Dashboard page and reloaded it to
  confirm the new values persisted (not merely staged in the form).

### Scope guardrails honored by 5S.4b.2

- Only the four Auth settings above were changed on the remote. **CAPTCHA,
  SMTP, MFA, rate limits, RLS, the database, migrations, saveflow, and
  production were not touched**, consistent with the surrounding sections
  (5S.3c CAPTCHA, SMTP OFF, MFA-not-implemented, rate-limit inventory) which
  remain accurate as written.
- Native leaked-password protection (HIBP) stays **OFF** on the Free plan,
  still compensated client-side exactly as documented in F-03; not in scope
  for this stage.
- JWT expiry remains **UNKNOWN** for the same reason documented in 5S.4a — not
  observable through the available Dashboard page, and the Management API path
  was deliberately not taken.
- This agent made no remote change, no push, and no deploy. `GHSA-qwww-vcr4-c8h2`
  remains the single accepted, documented `npm audit` finding (see the
  React Router section above); no other production finding was introduced.

### Remaining open items after 5S.4b.2 (unchanged, still tracked)

- Re-verify "Require current password when updating password" against current
  Supabase Auth API docs before any authenticated change-password screen is
  built (no such screen exists today).
- All items under "DEFERRED BEFORE CLOSED BETA" and "KNOWN/ACCEPTED FOR
  DEVELOPMENT" above are unaffected by 5S.4b.2 and remain as written.

## 5S.4c.2a — Recovery session lifecycle hardening — CLOSED

**Status: DONE, local-only.** No remote Supabase or Cloudflare configuration
was touched by this stage.

The 5S.4c.2 gate (above) made `ResetPasswordPage` render the new-password form
only when `AuthProvider`'s `isRecovery` flag is true. That flag lived only in
React state, so it reset to `false` on every reload — a real, still-valid
recovery session would fall back to the neutral "request a new link" panel
after a refresh, since auth-js does not re-fire `PASSWORD_RECOVERY` on a cold
reload (the URL's recovery parameters are already consumed by then).

**What changed**: `src/features/auth/recoverySession.ts` adds a tab-scoped
marker — `{ userId, expiresAt }`, nothing else (no token, password, or link) —
written to `sessionStorage` (cleared when the tab closes, never shared across
tabs, never sent over the network) the moment a genuine `PASSWORD_RECOVERY`
event is observed. `AuthProvider` now honors that marker on every session
resolution (`resolveRecovery`), but ONLY alongside a session it independently
obtained from Supabase via `getSession()`/`onAuthStateChange` — the marker
never grants anything by itself. A 15-minute TTL matches the AAL1 session
window already configured on `moneiro-dev` (5S.4a). The marker is dropped the
moment it no longer applies: wrong user, expired, sign-out, or a successful
password change (`completeRecovery()`, called from `ResetPasswordPage` right
before navigating away) — so the route can never be revisited to reuse a
already-spent or stale grant.

**This is defense-in-depth on the client only.** The actual authority for
whether `updateUser({ password })` is allowed to run is, as before, Supabase
Auth's own session — independently re-checked on every load. This marker does
not, and cannot, substitute for a server-side "secure password change"
control; it only closes the "does the grant survive a refresh" gap in the
client-side gate.

**Verified**:
- Unit: `src/features/auth/recoverySession.test.ts` (marker round-trip,
  cross-user rejection, TTL expiry, malformed-storage handling, and a static
  source-scan proving the module never references `localStorage`).
- Component: `src/features/auth/AuthProvider.test.tsx` (`PASSWORD_RECOVERY`
  → marker written; a fresh mount with a still-valid same-user marker
  recognizes recovery without a new event, i.e. simulated refresh;
  `completeRecovery()`; `SIGNED_OUT`; a different real user's session never
  inherits another user's marker; a stale/bogus marker present at mount grants
  nothing) and `src/features/auth/pages/ResetPasswordPage.test.tsx`
  (`completeRecovery()` is called exactly once on a successful change, never
  on failure; `updateUser` stays unreachable whenever `isRecovery` is false,
  covering every refusal reason uniformly).
- Real, local-only E2E (`e2e-dev-auth/authTransition.spec.ts`, run via
  `npm run test:e2e:dev-auth`, ephemeral users via the admin API, Mailpit for
  the real reset email, refuses to run against anything but
  `localhost`/`127.0.0.1`/`::1`): a real recovery link opens the form and the
  form is still there after a real `page.reload()`; a real successful password
  change ends the grant so the route cannot be reused; signing out while a
  grant is still open (never completed) ends it too; a bogus `?code=` with no
  real session never opens the form. The existing 5S.4c.2 gate test and the
  hotfix-regression suite in the same file were re-run unchanged and still
  pass. The real CAPTCHA-local PKCE regression
  (`e2e-captcha-local/captchaLocal.spec.ts`, 5S.3b) was also re-run unchanged
  and still passes, confirming `completeRecovery()` did not disturb that flow.
- `npm run test:security:auth-boundary` (18/18) re-run unchanged and passing —
  this stage does not touch JWT/RLS/cross-user isolation.

**Local tooling note**: `scripts/run-dev-auth-e2e.mjs` now temporarily adds
`http://localhost:5183/**` (this suite's own dev-server port) to local
`supabase/config.toml`'s `additional_redirect_urls` and restarts the local
stack so a real recovery email redirects back to it, then always restores the
original config and restarts again — even on failure or interrupt — mirroring
the pattern `scripts/run-captcha-local-e2e.mjs` already used for its own port.
Only two real `forgot-password` emails are sent across the whole 5S.4c.2a
suite, to stay well inside local `supabase/config.toml`'s
`[auth.rate_limit] email_sent = 2`/hour.

### Also fixed this stage: an ESLint false-positive on a local-only artifact

`supabase/.temp/` is a gitignored directory GoTrue/`supabase start` writes
locally (bundled Edge Runtime code, among other run state) — not source this
repo owns, and never committed. `eslint.config.js`'s `ignores` list did not
exclude it, so a local `npm run lint` run after `supabase start` had ever
executed would fail on a minified, machine-generated file with no relation to
this codebase. Fixed by adding `supabase/.temp/**` to that ignore list —
narrowly: `supabase/functions` (Deno, already ignored), `supabase/migrations`,
and `supabase/tests` (pgTAP) are all still linted/tracked exactly as before.

## 5S.4c.3b — Secure password change activated and manually verified — CLOSED

**Status: DONE, remote Dashboard toggle only. No code, migration, or config
file in this repository was changed to activate this.**

- **Verified 2026-07-28**, project `moneiro-dev` (ref `ulfiviabgadeeusmyovx`).
- **What changed on the remote**: **"Secure password change" is now
  enabled.** **"Require current password when updating"** was left
  **unchanged** — neither toggled nor otherwise touched. Andrei made this
  change manually in the Supabase Dashboard, saved the page, and reloaded it
  to confirm the new value persisted (not merely staged in the form) — the
  same verification discipline used for every prior remote change in this
  document (5S.3c, 5S.4b.2).
- **Manually verified by Andrei against the real `moneiro-dev` project**
  (real Dashboard, real Turnstile CAPTCHA, real email, no mocking): a
  password-reset request was submitted with CAPTCHA solved; the emailed
  recovery link was opened; a new, policy-compliant password was saved
  successfully; signing in with the new password succeeded; the old password
  was refused; and navigating to `/auth/reset-password` from an ordinary
  (non-recovery) authenticated session showed the neutral panel, never the
  new-password form. These are real, one-time, human-verified outcomes on the
  actual remote project — not something reproduced or re-run by this agent,
  and not evidence obtained through the Supabase Management API.
- **What this confirms, put together with the local-only findings of
  5S.4c.3a**: the real password-recovery flow this app uses
  (`authService.updatePassword` → `auth.updateUser({ password })`, no
  `current_password`, no `nonce`) remains compatible with "Secure password
  change" being enabled on `moneiro-dev`, because a recovery session is
  always freshly created — GoTrue only demands reauthentication (`nonce`) for
  a password change when the active session is **not** "recently signed in,"
  defined as created within the last 24 hours. The client-side recovery gate
  added in 5S.4c.2a — `ResetPasswordPage` renders the new-password form only
  when `AuthProvider.isRecovery` is true — continues to hold in front of this
  server-side setting: it is a separate, independent layer, not a
  precondition Supabase's own check depends on.

**Limitations — carried forward unchanged from 5S.4c.3a, not resolved by this
activation:**

- "Secure password change" is not absolute protection for a recently stolen
  session: per the behavior verified locally in 5S.4c.3a, a session younger
  than 24 hours is exempt from the reauthentication (`nonce`) requirement —
  an attacker holding a still-fresh, valid session token can still call
  `updateUser({ password })` directly against the Supabase Auth REST API,
  bypassing the Moneiro UI entirely, exactly as already true before this
  activation.
- The behavior of a session **older** than 24 hours (whether GoTrue actually
  then demands a `nonce`) was **not reproduced locally in 5S.4c.3a** — it
  could not be simulated there without fabricating session age or a JWT, and
  was marked UNKNOWN rather than assumed. It has not been reproduced here
  either; this section documents only what Andrei's manual walkthrough above
  actually exercised (a fresh recovery session).
- The separate effect of **"Require current password when updating"** on the
  recovery flow was **not isolated locally** in 5S.4c.3a — the installed
  Supabase CLI's `supabase/config.toml` schema has no key corresponding to
  that toggle, so it could not be enabled on the local stack to observe its
  effect independently of "Secure password change." That toggle remains
  unchanged on `moneiro-dev` by this stage, so this gap does not currently
  affect production behavior, but it also means this document still cannot
  make a claim about how the two settings would interact together against
  the recovery flow.
- This remains **defense-in-depth on the server side**, layered behind — not
  a replacement for — the client-side recovery gate documented in 5S.4c.2 /
  5S.4c.2a. Each layer is independently necessary: the client gate stops the
  Moneiro UI from ever exposing the form to a non-recovery session; this
  server-side setting constrains what Supabase Auth itself will accept
  regardless of what any client sends.
- No automated Management API verification was performed for this stage —
  everything above is Andrei's manual Dashboard/application walkthrough, the
  same evidentiary standard as 5S.4a and 5S.4b.2.

**Rollback (minimal, if recovery ever starts failing on `moneiro-dev`):**
disable **only** "Secure password change" in the `moneiro-dev` Dashboard —
no other Auth setting (CAPTCHA, SMTP, MFA, rate limits, URL configuration,
"Require current password when updating") should be touched as part of that
rollback. Investigate the actual cause before re-enabling it.

## 5S.5a — Session cache isolation — CLOSED

**Status: DONE, client-side only. No schema, RLS, migration, or remote Auth
setting was touched.**

### The cause

`AuthProvider` (`src/features/auth/AuthProvider.tsx`) owns the Supabase
session and reacts to every `onAuthStateChange` event, but until this stage
it never touched the app's single, module-level TanStack Query cache
(`src/app/queryClient.ts`'s `queryClient`, provided once via
`QueryClientProvider` in `AppProviders` — see `src/app/App.tsx`). Query keys
in this app are scoped by household/user id (e.g. `['accounts', householdId]`
in `src/features/finance/useFinance.ts`), so a direct "wrong data under the
same key" collision was already unlikely — but the cache itself is a single
in-memory object that outlives any individual sign-in, shared across the
whole SPA session. Nothing cleared it on sign-out, and nothing cleared it if
a second user signed in directly without an intervening sign-out. A
compromised or careless shared/kiosk device could therefore have kept the
previous user's query results (and any pending/failed mutation payloads,
which can carry financial amounts) resident in the browser's memory after
that user logged out.

**This was reproduced, not assumed**, before any fix: a controlled test
(`src/features/auth/AuthProvider.test.tsx`, "session cache isolation
(5S.5a)") seeded a real `QueryClient`'s query cache and mutation cache with
data tagged as belonging to a user, drove `AuthProvider` through its real
`onAuthStateChange` callback with a real `SIGNED_OUT` event, and asserted on
that same client afterward. Run against the pre-fix code, 4 of the 8
assertions in that suite failed — the seeded data survived `SIGNED_OUT`
outright, and survived a direct user-A-to-user-B switch — confirming the gap
before any implementation began.

### The clearing mechanism

`AuthProvider` now calls `useQueryClient()` (the app's real
`QueryClientProvider` already wraps it — see `App.tsx` — so no new provider
or singleton was introduced) and calls that client's `clear()` inside the
`onAuthStateChange` handler, before `setSession()` runs, so no component can
render with a stale value for whichever user the event is about to hand the
tab to. `QueryClient.clear()` (the installed `@tanstack/query-core@5.101.4`)
empties **both** the query cache and the mutation cache in one synchronous,
idempotent call — confirmed by reading its actual implementation, not
assumed from the type signature alone.

A `previousUserIdRef` tracks the user id this tab last knew about, so the
decision is based on whether the incoming session belongs to a **different**
user, not merely on which event fired:

| Event | Clears the cache? |
|---|---|
| `SIGNED_OUT` | **Always.** |
| `TOKEN_REFRESHED` | **Never** — same user, same data, only a new token. |
| `SIGNED_IN` (or any other event) for the **same** user as before | **No** — e.g. a token refresh surfaced as `SIGNED_IN`, or another tab/device. |
| `SIGNED_IN` (or any other event) for a **different, non-null** previous user — a direct A→B switch with no intervening `SIGNED_OUT` | **Yes**, before that user's data can render. |

The recovery-session marker (5S.4c.2a) is untouched by this change and
continues to be cleared on the same `SIGNED_OUT` event, independently, via
its own existing code path (`clearRecoverySession()`).

### Verified

- Unit/component (`src/features/auth/AuthProvider.test.tsx`, describe block
  `session cache isolation (5S.5a)`, 8 tests, all passing against the fixed
  code): seeded data present before any event; `SIGNED_OUT` clears the query
  cache; `SIGNED_OUT` clears the mutation cache; `TOKEN_REFRESHED` does not
  clear; a repeated `SIGNED_IN` for the same user does not clear; a direct
  A→B switch (no intervening `SIGNED_OUT`) clears A's data before B's session
  is reflected; logging out twice in a row is safe and idempotent; the
  recovery marker is still cleared by the same `SIGNED_OUT` event that clears
  the cache. No token, password, recovery link, or other secret appears in
  any of these tests.
- Real, local-only E2E (`e2e-dev-auth/authTransition.spec.ts`, describe block
  `session cache isolation across users (5S.5a)`, run via
  `npm run test:e2e:dev-auth`, two ephemeral users via the admin API, no
  remote project touched): user A signs in in a real browser, is given one
  real account via `ensure_personal_setup()` + a direct insert, and sees its
  name on `/app/money`; A logs out; user B signs in in the **same** browser
  tab/context and is given a different real account. The test polls the page
  body text repeatedly while navigating to and loading `/app/money` as B —
  not just once at the end — and asserts A's account name is **never**
  present, not even transiently, while confirming B's own account name loads
  and displays correctly. Passed.
- The full existing suite (`npm run test`, `npm run test:e2e`,
  `npm run test:e2e:dev-auth`, `npm run test:security:auth-boundary`) was
  re-run after this change and remains green — including every 5S.4c.2 /
  5S.4c.2a recovery-session test, several of which already exercised a direct
  A→B user switch in the same tab (for the recovery marker) and now
  incidentally also exercise this cache-clearing path on the same event,
  with no regression.

### What this does and does not replace

Row-Level Security (`supabase/migrations/*finance_core*` and related
migrations) remains the primary, server-side control: no query this app
makes can ever return another household's data in the first place, regardless
of what is or isn't cached client-side. This stage does not change RLS, and
does not need to — it addresses a different risk entirely: data this user's
*own*, legitimately-authorized queries already returned, staying resident in
this browser's memory after that user is no longer the one using the device.
On a personal, single-user device this was already a low-severity gap (the
same person signed back in would just see their own data again); the
concrete risk this closes is a **shared or kiosk-style device**, where a
second person using the same browser tab could otherwise have had a brief
window — or, before this fix, an indefinite one — during which the previous
user's cached financial data was still sitting in memory.

## 5S.6a — Safe route and profile failure recovery — CLOSED

**Status: DONE, client-side only. No schema, RLS, migration, RPC, remote Auth
setting, or financial calculation was touched.**

### The causes

Two independent gaps, both reproduced with a real failing test *before* any
fix, per this stage's own rule against assuming a defect:

1. **No route-level error boundary anywhere.** `src/app/routes.tsx`'s
   `createBrowserRouter` call had zero `errorElement`s on any route. A
   structural test walking the real exported `router` (`src/app/
   routes.test.tsx`) confirmed every single route chain — public, Auth,
   onboarding, `/app` — was uncovered. React Router's own default fallback
   for an uncovered route (confirmed by reading its actual implementation,
   not assumed) renders `"Unexpected Application Error!"` together with the
   **raw `error.message`**, and in dev the raw stack trace, directly into
   the DOM — exactly the kind of exposure this gate exists to prevent.
2. **`ProfileGate`'s missing retry state.** `ProtectedRoute` and
   `OnboardingGuard` both had `if (profile.isError) return <FullScreenLoader
   />` — byte-identical to their own loading-state branch. A profile query
   failure therefore rendered the same infinite spinner as "still loading,"
   with no error message and no way to recover short of a manual page
   reload. Reproduced directly: a test asserting a retry control exists when
   `profile.isError` is true failed against the unmodified guards.

### Files modified

`src/components/routing/RouteErrorBoundary.tsx` (new),
`src/components/routing/ProfileGate.tsx` (new),
`src/components/routing/guards.tsx`,
`src/app/routes.tsx`,
`src/features/dev/RouteErrorHarness.tsx` (new, dev/e2e-only),
`src/i18n/locales/{en,ro}/{common,errors}.ts`,
plus the test files listed below.

### Route error UI and retry

A single `errorElement` (`RouteErrorBoundary`) wraps the entire route tree —
one new pathless root route in `src/app/routes.tsx`
(`{ element: <Outlet />, errorElement: <RouteErrorBoundary />, children:
routes }`) around the existing public/Auth/onboarding/`/app`/dev/not-found
routes. React Router bubbles an uncaught render error up to the nearest
ancestor `errorElement`; since this is the only one in the tree, it always
catches. A dedicated structural test (`src/app/routes.test.tsx`) guards this
going forward — it fails if any real route chain ever loses errorElement
coverage.

`RouteErrorBoundary` shows a calm, generic message (`role="alert"`, a
focused `<h2>` heading, no `dangerouslySetInnerHTML`) in the active language
(EN/RO, verified in both), with two real actions: **Try again**, which calls
`navigate(0)` — React Router's own mechanism for re-attempting the current
route without a page reload or losing the Supabase session — or, if the
caught error's message matches a dynamic-`import()` failure pattern (a stale
build chunk), a **real, one-time `window.location.reload()`** instead, since
an in-app retry cannot fetch a fresh asset manifest. The second button
navigates somewhere safe based on the *current* auth status (`/app/today` if
authenticated, `/auth/sign-in` otherwise) with `replace: true` — no redirect
loop, since it never re-enters the errored route. The caught error itself
(`useRouteError()`) is never logged (no `console.*`) or rendered anywhere;
server-side error reporting/observability is explicitly out of scope for
this stage, tracked as a separate, later operational concern.

### ProfileGate and retry

`src/components/routing/ProfileGate.tsx` centralizes the profile
loading/error/retry state that used to be duplicated inline in both guards —
mirroring the existing `HouseholdGate` pattern exactly (same visual
structure, same `Alert` + `Button` primitives, same `refetch()`-based retry
with a `loading` state that disables the button while in flight). `useProfile`
itself (and `profileService.ts`) were not touched — only the two guards were
refactored to delegate: `ProtectedRoute`/`OnboardingGuard` now wrap their
`Outlet`/`Navigate` decision in `<ProfileGate>{(profile) => ...}</ProfileGate>`,
receiving the resolved, non-optional profile row only once it has genuinely
loaded. A legitimately-not-yet-created profile (`isPending`/`isLoading`, no
error) is architecturally indistinguishable from "still loading" in this
gate — there is no separate "missing profile" branch to confuse with a
network error, and no premature redirect to `/onboarding` on a failed
request.

### Verified

- Unit/component: `src/components/routing/RouteErrorBoundary.test.tsx` (9
  tests — Moneiro's UI replaces React Router's default screen; the raw
  error message is never visible; retry calls `navigate(0)`; safe navigation
  targets the right destination for both auth states; EN/RO; `role="alert"`
  + focused heading; no `dangerouslySetInnerHTML`; a chunk-load-style error
  reloads instead of navigating) and `src/components/routing/
  ProfileGate.test.tsx` (8 tests — loading, error+retry, raw-error-never-
  shown, retry-button-disabled-in-flight, successful retry renders children,
  failed retry keeps the safe state, a pending/non-error profile is never
  confused with an error). `src/components/routing/guards.test.tsx` adds 4
  integration tests proving `ProtectedRoute` correctly surfaces this same
  behavior end-to-end (including that the raw Supabase error text never
  reaches the DOM). `src/app/routes.test.tsx` structurally guards that every
  real route chain stays covered.
- Real, local-only E2E: `e2e/route-error.spec.ts`, driven through a new
  dev/e2e-only harness (`/dev/route-error`, gated by the same
  `import.meta.env.DEV || VITE_E2E === 'true'` convention as every other
  `/dev/*` harness — confirmed **absent** from the real `npm run build`
  output by grepping `dist/`) — a real render error in a real browser shows
  the Moneiro UI (not React Router's default screen, no raw message), retry
  genuinely re-renders the route, safe navigation reaches sign-in, the
  heading is focused, and there is no horizontal overflow at any configured
  viewport (320px through 1440px — the suite runs every spec across all six
  configured breakpoints). 30/30 passed. `e2e/*` (full suite, 559 passed / 5
  pre-existing skips), `test:e2e:dev-auth` (8/8, including the unrelated
  5S.4c.2/5S.4c.2a/5S.5a suites re-run unchanged), and
  `test:security:auth-boundary` (18/18) all re-run and remain green,
  confirming this stage introduced no regression to auth, recovery, or
  session cache isolation.

### Limits

This closes UI-level exposure and recoverability — it does not replace
server-side error observability or reporting (capturing/aggregating what
actually failed for the team to act on), which remains a separate,
later operational stage. The chunk-load-error detection is a message-pattern
heuristic, not a guaranteed classification of every possible transient
failure; worst case, a non-chunk error is retried in-app first (harmless —
the user can still reach the reload path by clicking "Try again" again, or
by refreshing the page themselves) rather than reloading immediately.

## 5S.7b — CAPTCHA-protected verification resend — CLOSED

**Status: DONE, client-side + local-verified only. No remote Auth setting was
changed — CAPTCHA is already active on `moneiro-dev` (5S.3c) and this stage
requires no further remote action.**

### The cause

5S.7a's read-only rate-limiting/abuse-surface audit found that `auth.resend({
type: 'signup' })` — used by `VerifyEmailPage`'s "Resend email" button — was
the only Auth flow the installed SDK supports a `captchaToken` for
(`ResendParams.options.captchaToken`, confirmed against
`node_modules/@supabase/auth-js/dist/module/lib/types.d.ts`) that this app's
`authService.resendVerification` was not yet sending. Reproduced before any
fix: a test asserting the SDK call's `options.captchaToken` was set failed
against the unmodified code (the call never included the field at all).

### The fix

`authService.resendVerification(email, captchaToken?)` — a new, optional,
default-`undefined` second parameter passed straight through as
`options.captchaToken`, mirroring `signUp`/`signIn`/`requestPasswordReset`
exactly. `VerifyEmailPage` now renders the same `TurnstileWidget` (no second
implementation) gated on `captchaEnabled`, with the identical
solve → submit → reset lifecycle already used by SignUpPage/SignInPage/
ForgotPasswordPage: a missing token blocks the resend client-side
(`auth:errors.captchaRequired`) before any request is made; a solved token is
sent and the widget is reset immediately after the attempt resolves —
**success or failure** — so a second resend always requires a fresh solve.
With CAPTCHA disabled (`VITE_CAPTCHA_ENABLED` unset), no widget renders and
`resendVerification` is called with `captchaToken: undefined`, byte-identical
to the pre-existing behavior.

**A build detail worth recording**: the installed JS SDK's `resend()` (like
`signUp()`) sends the token over the wire as `gotrue_meta_security.captcha_token`,
not `options.captchaToken` — that name is purely the SDK-level parameter;
confirmed by reading the SDK's own request-building code
(`node_modules/@supabase/auth-js/dist/module/GoTrueClient.js`) while building
the real local E2E test below, not assumed. The app only ever calls the SDK
method (`authService.ts`), never constructs this wire body itself, so this
detail affects test design, not application code.

### `captcha_failed` / rate-limit / neutrality

Unchanged, and reused as-is: `authErrorKey()` already mapped
`captcha_failed` and `over_email_send_rate_limit`/`over_request_rate_limit`
to safe, translated messages before this stage, and `VerifyEmailPage`
already rendered whatever `errorKey` `resendVerification` returned through
that same translation lookup — never raw JSON, never a Supabase error object.
No enumeration risk: the resend flow was already neutral (it never reveals
whether an address exists) and stays that way.

### Verified

- Unit: `src/features/auth/authService.test.ts` (2 tests — no token by
  default; a supplied token transmitted exactly as `options.captchaToken`).
- Component: `src/features/auth/pages/VerifyEmailPage.test.tsx` (13 tests —
  disabled/no-widget behavior unchanged; enabled + solved token transmitted,
  exactly one call; enabled + no token blocks with zero calls; the token
  never appears in the URL, `Storage.prototype.setItem`, or `console.*`
  across a full lifecycle; reset on success; reset on failure; an
  expired/cleared token re-blocks until re-solved; a widget error and a
  missing site key both fail closed (page-level — the widget's own internal
  guarantees for these are TurnstileWidget's own test file, reused unchanged,
  not duplicated here); a double-click while in flight calls Auth once;
  `captcha_failed` and rate-limit responses render their safe translated text
  with no raw JSON; EN and RO).
- Real, local-only E2E mock suite (`e2e-captcha/captcha.spec.ts`, run via
  `npm run test:e2e:captcha`, Turnstile script + Supabase Auth both
  intercepted, zero live network calls): resend blocked without solving,
  proceeds with a token, widget resets after the attempt, no horizontal
  overflow — in both EN and RO, at every configured viewport. 28/28 passed
  (up from 20 before this stage).
- Real, local-only E2E against the actual local Supabase stack
  (`e2e-captcha-local/captchaLocal.spec.ts`, run via
  `npm run test:e2e:captcha-local`, CAPTCHA temporarily enabled on the local
  stack by the existing wrapper script and always restored afterward — see
  below): a fresh **unconfirmed** ephemeral user (`email_confirm: false`,
  admin API, deleted in `afterAll`) is used throughout. An empty
  `captcha_token` is rejected server-side by GoTrue itself before Cloudflare
  is ever asked (`captcha_failed`, "no captcha_token found"). A **real**
  Cloudflare-solved widget token — read directly from the hidden
  `cf-turnstile-response` input Cloudflare's own script creates once solved,
  never submitted anywhere before being read, so still unconsumed — is
  accepted by real local GoTrue, and Mailpit confirms a real (locally-
  captured, never external) confirmation email was actually queued. 5/5
  passed, including the 4 pre-existing tests in the same file, unchanged.
  `supabase/config.toml` was verified restored byte-identical after the run
  (`git status`/`git diff` clean on that file both before and after).

  **A genuine local-environment limit, documented rather than worked
  around**: a *malformed-but-present* token (e.g. a garbage string) cannot be
  proven rejected against the local stack, because it is configured with
  Cloudflare's own official "always passes validation" dummy secret key
  (`1x0000000000000000000000000000000AA` — already documented in this file
  under 5S.3b), which by Cloudflare's own design accepts any non-empty token
  value regardless of content. Confirmed by direct reproduction while
  building this stage. Real malformed-token-*value* rejection (a real secret
  actually invalidating a garbage token) is proven separately, against
  `moneiro-dev`'s real secret, in
  `security-tests-remote/captchaRemoteBoundary.test.ts` — that coverage
  already existed for sign-up/sign-in/forgot-password before this stage and
  was not extended to resend here (out of scope: this stage does not touch
  `moneiro-dev`).
- The full existing suite was re-run unchanged and remains green: `npm run
  test` (1028/1031, 3 pre-existing skips), `npm run build`, `npm run test:e2e`
  (main suite), `npm run test:e2e:dev-auth`, and `npm run
  test:security:auth-boundary` (18/18) — confirming this stage introduced no
  regression to sign-up/sign-in/forgot-password/recovery/session isolation or
  the earlier CAPTCHA/rate-limit work.

### Scope discipline

Remote Auth rate limits, `fx-rates`, RLS, migrations, and every other 5S.7a
finding besides this one were deliberately left untouched — this stage closes
exactly the one gap it was scoped to close.

## 5S.7c.1 — FX provider rate limiting prepared locally — NOT YET REMOTE

**Status: implemented and verified against the local Supabase stack only. The
migration has NOT been applied to `moneiro-dev` and the updated Edge Function
has NOT been deployed there — both remain exactly where 5S.7a's audit left
them. Local and remote are intentionally one migration apart until a
separate, explicit activation stage runs `supabase db push` /
`supabase functions deploy fx-rates`.**

### The gap

5S.7a's read-only audit found that `fx-rates` had no server-side limit on how
many real requests to the external Frankfurter provider a single
authenticated user could trigger — only the client-side 1-hour cooldown
(`getSyncState`/cooldown check), which is UX only and never a security
control, since a client can always be bypassed. An authenticated user could,
in principle, drive an unbounded number of distinct (pair, date) combinations
through the cache-miss path, each one a real outbound request to Frankfurter.

### The fix

A new table and function, `public.fx_provider_rate_limits` /
`public.consume_fx_provider_quota()`
(`supabase/migrations/20260728202158_fx_provider_rate_limit.sql`), enforce
**60 real provider calls per authenticated user per rolling 1-hour window**:

- **Cache hits consume nothing.** The quota check sits immediately before the
  real provider `fetch()`, after the cache-hit and cooldown-skip paths in
  both the pure handler (`src/features/fx/edgeHandler.ts`) and the Deno Edge
  Function (`supabase/functions/fx-rates/index.ts`) — a served-from-cache or
  cooldown-suppressed request never calls `consume_fx_provider_quota()` at
  all.
- **Every real attempt consumes one unit, success or failure, never
  refunded.** The quota is consumed before the `fetch()`, not after a
  successful response, so a Frankfurter outage still counts against the
  user's budget (this is deliberate: a failing provider is exactly the
  scenario a limit exists to contain).
- **Atomic and persistent in Postgres**, not an in-memory Edge Function
  counter — Edge Function instances are distributed, so an in-memory counter
  would reset per-instance and be trivially bypassed by load-balanced
  requests. `consume_fx_provider_quota()` locks (creating if absent) exactly
  one row per user via `select ... for update`, so two calls for the *same*
  user always serialize on that row lock.
- **Independent per user, keyed by the real authenticated user id.** The Edge
  Function obtains `user.id` exclusively from `userClient.auth.getUser()` —
  the same pattern already used for every other identity check in this
  function — never from the request body. The quota function itself never
  reads `auth.uid()` or the JWT; it only ever receives `p_user_id` from the
  Edge Function's own verified value.
- **The 61st request in-window returns HTTP 429** with a `Retry-After` header
  (`retry_after_seconds` from the function, always ≥ 1) and a stable generic
  body (`{"error":"rate_limited"}` — no SQL, no provider detail) — and,
  critically, the provider is never called for that request.
- **A failed quota check fails closed**: if the RPC itself errors,
  `consume_fx_provider_quota()`'s caller returns HTTP 503
  (`{"error":"rate_limit_unavailable"}`) and the provider is never called —
  the function never guesses a user is within budget.
- **The window resets** once `now() >= window_start + 1 hour`; the next
  request after expiry starts a fresh window with `request_count = 1`.

### No new data, no new client-facing surface

`fx_provider_rate_limits` holds only `user_id` (FK to `auth.users`, `on
delete cascade`), `window_start`, and `request_count` — no email, JWT,
client-supplied IP, currency pair, amount, or other personal/financial data.
RLS is enabled with an explicit deny-all `select` policy for `authenticated`
(the same pattern already used for `fx_sync_state`), and `anon`/
`authenticated` have every table privilege explicitly `revoke`d. Only
`service_role` — the Edge Function's own client — can reach either the table
or `consume_fx_provider_quota()` (`revoke ... from public, anon,
authenticated; grant execute ... to service_role`, plus the table-level
`select, insert, update` grant `service_role` needs since its `BYPASSRLS`
attribute skips RLS but never substitutes for an ordinary table `GRANT`). The
function stays `SECURITY INVOKER` with `set search_path = ''`, matching this
project's existing convention — no `SECURITY DEFINER` function exists
anywhere in this schema, and this stage does not introduce the first one.

### Verified — local Supabase only

- **pgTAP** (`supabase/tests/fx_provider_rate_limit.test.sql`, 17 tests, run
  via `supabase test db` against a fully reset local stack): the table exists
  with RLS enabled; `anon`/`authenticated` reach neither the table nor the
  function (`42501` on both); `service_role` can call the function; requests
  1–60 for one user are all allowed, request 61 is denied; `remaining` is
  correct on a fresh user's first call; `retry_after_seconds` is positive
  once exhausted; a second user's quota is completely unaffected by the
  first user's exhaustion; a burst of 70 rapid same-user requests never
  allows more than 60 (the strongest same-process proof of the row-lock's
  atomicity a single pgTAP transaction can produce — see the in-file comment
  on why true cross-connection concurrency can't be simulated inside one
  transaction); an artificially expired window resets and the next request
  is allowed again; at most one row ever exists per user even after 60+
  requests; deleting the user cascades to remove their quota row; and the
  pre-existing `fx_rates` grants for `authenticated` are unchanged. 189/189
  pgTAP tests pass repo-wide (up from 172), across all 14 suites.
- **Unit** (`src/features/fx/edgeHandler.test.ts`, 6 new tests added to the
  existing 13, mocking `consumeProviderQuota` — no live Frankfurter call): a
  cache hit consumes zero quota; a real fetch consumes exactly one unit; a
  failed provider call still consumes its unit; an exhausted quota returns
  `rate_limited` with the RPC's `retryAfterSeconds` surfaced and the provider
  never called; a failed quota check returns `quota_unavailable` and the
  provider is never called; a cooldown-skipped attempt also consumes zero
  quota. 19/19 pass in this file; 1034/1037 pass repo-wide (3 pre-existing
  skips, unchanged).
- **Local DB validation**: `supabase db reset --local` applies all 29
  migrations from scratch, including the one new migration from this stage,
  with no error; `supabase migration list --local` confirms exactly one new
  local migration and does not touch or query `moneiro-dev` (the `--local`
  flag scopes the command to the local database's own applied-migrations
  ledger); the installed Supabase CLI (2.110.0) exposes no local advisor-lint
  subcommand, so the "run advisors" step is N/A here rather than invoked
  against the remote project (out of scope for a local-only stage).
- **Full app suite re-run unchanged and green**: `npm run lint`, `npm run
  typecheck`, `npm run test` (1034/1037, 3 pre-existing skips), `npm run
  build`, `npm run test:e2e` (559/564, 5 pre-existing skips), `npm run
  test:e2e:dev-auth` (8/8), `npm run test:security:auth-boundary` (18/18),
  `npm audit --omit=dev` (only the already-accepted `GHSA-qwww-vcr4-c8h2`
  React Router advisory, no new findings) — confirming this stage introduced
  no regression anywhere else, including the FX conversion math, formulas,
  BigInt/decimal-string precision, provenance, or the existing `fx_rates`/
  `fx_sync_state` cache.

### A real finding from writing the pgTAP suite

The first pgTAP run (before this table's grants were complete) proved that
`service_role`'s `BYPASSRLS` attribute does **not** imply ordinary table
`SELECT`/`INSERT`/`UPDATE` access — confirmed directly with `set role
service_role` against `fx_sync_state` too, which has the same gap. The
migration was corrected to explicitly `grant select, insert, update ...  to
service_role` on the new table; `fx_sync_state`/`fx_rates` were left
untouched (out of scope — a pre-existing, unrelated table this stage must
not modify).

### Scope discipline

FX calculation logic, rate formulas, monetary precision (`BigInt`/decimal
strings), FX provenance, existing `fx_rates` data, the existing cache, and
supported currency pairs are all untouched — this stage only adds a quota
check ahead of the real provider call. Authentication, CAPTCHA, other
financial modules, and all historical migrations besides the one new file
are untouched. **The migration has not been applied to `moneiro-dev` and the
updated Edge Function has not been deployed — this stage is local-only by
design**, per its explicit scope.

## 5S.7c.1b — FX rate-limit runtime unified; real local HTTP + concurrency proof — NOT YET REMOTE

**Status: implemented and verified against the local Supabase stack only.
Nothing new applied to or deployed on `moneiro-dev` — local now carries two
migrations remote does not (`20260728202158_fx_provider_rate_limit.sql` from
5S.7c.1, and the corrective grants migration below).**

### The gap this stage closes

A read-only audit (5S.7c.1a) found that `supabase/functions/fx-rates/index.ts`
(the real deployed entrypoint) and `src/features/fx/edgeHandler.ts` (the
unit-tested pure handler) were two hand-kept-in-sync copies of the same
policy — duplicated, not shared — with no automated guard against them
silently diverging, and no test that ever executed `index.ts` itself. The
"burst-atomicity" pgTAP test was also flagged as sequential (a single-session
PL/pgSQL loop), not a proof of real concurrency.

### A. One production handler

`index.ts` is now a thin Deno entrypoint: it verifies the caller's identity
(`auth.getUser()` — the shared handler is transport-agnostic and never sees a
user id), parses/bounds the HTTP request, wires `FxHandlerDeps` to real
Postgres/`fetch()` I/O, and maps `FxHandlerResult` to HTTP. Every decision —
source selection, cache/cooldown logic, the provider-attempts loop, the
quota allow/deny outcome — lives exclusively in `handleFxRates()`
(`src/features/fx/edgeHandler.ts`), imported directly via a relative path
(`import { handleFxRates } from '../../../src/features/fx/edgeHandler.ts'`).
`edgeHandler.test.ts` unit-tests that exact function — production and tests
now run the identical implementation, not a port of it. Deno requires
explicit file extensions on relative imports, so `edgeHandler.ts` and its own
dependencies (`dates.ts`, `sources.ts`, `provider.ts`) now import each other
with `.ts` suffixes; this is accepted by the Node/Vite side too
(`allowImportingTsExtensions` in `tsconfig.app.json`), so nothing changed for
`npm run build`/`typecheck`. `index.ts`'s local re-implementations of source
selection, date math, and the Frankfurter URL/response parser (previously
duplicated from the same `src/features/fx/*` modules) were deleted entirely.

A structural guard (`src/features/fx/edgeFunctionParity.test.ts`, 12 tests,
runs in `npm run test`) reads `index.ts`'s own source text — the only
automated check that ever looks at it, since `supabase/functions` is
excluded from `tsc`/`eslint` — and asserts: it imports and calls
`handleFxRates`; it never re-implements source selection, date math, the
provider loop, or the quota allow/deny decision locally; it never reads a
client-supplied user id, quota limit, or window duration; the quota RPC is
always called with only `p_user_id: user.id`; and the provider-URL override
guard (below) is real and correctly shaped. This is what would catch a
future edit to one file and not the other.

### The provider-URL override guard (local test support, production-safe by default)

`FX_PROVIDER_BASE_URL` is only ever honored when `FX_LOCAL_TEST_MODE=1` is
*also* explicitly set, and only when it resolves to a loopback hostname
(`localhost`/`127.0.0.1`/`::1`) — any other case (the flag unset, a malformed
URL, a non-loopback host) falls back to the real, hardcoded
`https://api.frankfurter.dev/v2`. A stray or misconfigured
`FX_PROVIDER_BASE_URL` can therefore never silently redirect production
traffic. `edgeFunctionParity.test.ts` statically asserts this fallback logic.

### B. Real local HTTP coverage (`security-tests-fx/fxEdgeLocal.test.ts`, run via `npm run test:security:fx-edge-local`)

Serves the real function tree locally (`supabase functions serve
--env-file <tmp>`, no positional function name — this also serves the
provider mock, see below) and drives it with real HTTP requests from a real
local user (`signUp` against the real local GoTrue), through real PostgREST.
Covers: no `Authorization` header → 401; a cache miss consumes exactly one
quota unit and calls the provider exactly once (`externalCalls: 1`, and
independently confirmed by a new row in `fx_rates`), the next identical
request is a cache hit consuming zero; an exhausted quota → 429 with a
positive numeric `Retry-After`, a generic body, and zero provider calls
(independently confirmed: no `fx_rates` row is ever created for that pair);
a real RPC failure (the grant temporarily revoked, restored in `finally`) →
503, zero provider calls, and the response body is scanned for `select`,
`insert`, `permission denied`, `postgres`, `password`, `service_role`,
`stack`, `.sql` — none present; a failed provider attempt still consumes its
quota unit (never refunded); the immediate retry is cooldown-skipped and
consumes zero.

**The FX provider is `supabase/functions/fxmockprovider-localtest`** — a
sibling Edge Function, never deployed, not a host-side mock server. Building
this suite found that a Node HTTP server bound to the host's `127.0.0.1` is
**not reachable from inside the local edge-runtime's Docker container**
(confirmed empirically: every request produced a transport-level outage with
zero mock hits, even though `FX_LOCAL_TEST_MODE`/`FX_PROVIDER_BASE_URL` were
verifiably correct inside the container's own environment). A sibling
function *is* reachable — through the edge-runtime's own internal loopback
listener on port 8081 (discovered empirically; undocumented, but a literal
`127.0.0.1` address) — so `resolveProviderBaseUrl()`'s loopback-only guard
needed no exception for this. The mock is deliberately stateless: it always
answers a Frankfurter-v2-shaped response, except when the requested quote
currency is the literal string `"XXX"` (ISO 4217's reserved "no currency"
code), which it answers with a synthetic 500 — the test controls
success/failure purely by which pair it asks `fx-rates` to resolve, with no
shared mutable state and no control protocol. `supabase/config.toml` gained
one new, permanent, narrowly-scoped section,
`[functions.fxmockprovider-localtest]` with `verify_jwt = false` — this
function is only ever called by `fx-rates`' own unauthenticated
server-to-server `fetch()`, never by a client, so it carries no user JWT;
`fx-rates` itself keeps the default `verify_jwt` (unset, stays enabled).
Building this suite also surfaced a real, deterministic bug (see below), not
a flake: every first-ever request to a fresh pair failed both the preferred
source and the blend fallback until this config change, because the
sibling call was being rejected for a missing JWT before ever reaching the
mock's own code.

### A real bug found while building the HTTP suite: `service_role` couldn't write `fx_rates`/`fx_sync_state`

The very first real HTTP request against a genuine cache miss failed with
"fx_rates upsert did not produce a readable row" — `service_role` had **zero**
`SELECT`/`INSERT`/`UPDATE` grants on either `fx_rates` or `fx_sync_state`,
confirmed directly with `set role service_role; select ...`. This is a
pre-existing bug from Etapa 3C.6 (`20260724143900_fx_rates_engine.sql`),
unrelated to and predating the rate limiter — `BYPASSRLS` skips RLS but was
never a substitute for an ordinary table `GRANT`, the same class of gap
already found and fixed for `fx_provider_rate_limits` in 5S.7c.1. It has
silently blocked the real fx-rates Edge Function's cache read/write path in
any real deployment; nothing before this stage ever exercised the real HTTP
path against a real cache miss to catch it. Per the never-touch-a-historical-
migration rule, a new corrective migration was created via the real CLI
command (`npx supabase migration new fx_rates_service_role_grants` →
`20260729105700_fx_rates_service_role_grants.sql`) — grant-only, no RLS/
policy/schema change, full rollback documented in its opening comment,
`fx_rates`'/`fx_sync_state`'s `anon`/`authenticated` grants and RLS policies
completely untouched (confirmed unchanged by pgTAP test 17, which predates
this stage).

### C. Real concurrency proof (`security-tests-fx/fxConcurrency.test.ts`, run via `npm run test:security:fx-concurrency`)

80 genuinely concurrent HTTP requests (`Promise.all` over 80
`admin.rpc('consume_fx_provider_quota', ...)` calls, real local PostgREST,
`service_role` key held only in-process) against a single fresh user's quota
row resolve to **exactly 60 `allowed: true` and 20 `allowed: false`**,
`request_count = 60`, and exactly one row — deterministically, confirmed
twice more on independent clean local database resets. Repeated against a
second, independently fresh user (the same starting condition a full
`db reset --local` would produce for that user, since quota state is fully
scoped per `user_id` with zero cross-user interaction) with an identical
result, and the first user's final state is confirmed completely unaffected
by the second user's burst. **No SQL defect was found** — the existing
`INSERT ... ON CONFLICT` + `SELECT ... FOR UPDATE` pattern from
`consume_fx_provider_quota()` (committed in 5S.7c.1, unmodified here) holds
correctly under real concurrent connections, not just the sequential pgTAP
loop. True cross-connection concurrency, honestly: this suite opens real,
independent HTTP connections through PostgREST (not a single-session
PL/pgSQL loop), which is the strongest concurrency proof available without
standing up additional infrastructure.

### Residual risks / what remains neither applied nor deployed

- Neither migration (`fx_provider_rate_limit`, `fx_rates_service_role_grants`)
  has been applied to `moneiro-dev`; the updated `fx-rates` Edge Function has
  not been deployed. Local is two migrations ahead of remote.
- The internal edge-runtime port (`8081`) that makes the sibling mock
  reachable is empirically discovered, not documented by Supabase — it is
  used only inside `security-tests-fx/fxEdgeLocal.test.ts` (never inside
  `index.ts` itself), so a future edge-runtime version change could only
  ever break this local test's own reachability, never production behavior.
- `fxmockprovider-localtest` must never be deployed — its header comment
  says so explicitly, and it carries `verify_jwt = false`, appropriate only
  because it is local-test-only infrastructure never reachable outside a
  local dev stack.
- Rollback for `20260729105700_fx_rates_service_role_grants.sql` is
  documented in its own opening comment (four `revoke` statements, reverse
  order); it has never been applied anywhere but the local stack, so there
  is nothing to roll back on `moneiro-dev`.

### Verified

- `edgeFunctionParity.test.ts`: 12/12 (structural handler-unification guard
  + provider-URL override guard).
- `fxEdgeLocal.test.ts`: 5/5, real HTTP against the real local stack,
  confirmed stable across repeated clean resets.
- `fxConcurrency.test.ts`: 3/3, real concurrent PostgREST requests, confirmed
  deterministic across repeated clean resets.
- Local DB: `supabase db reset --local` applies all 30 migrations from
  scratch with no error; `supabase test db` — 189/189 pgTAP tests pass across
  all 14 suites (unchanged pass count from 5S.7c.1 plus the new grants
  migration having zero effect on any existing assertion).
- Full app suite re-run and green: `npm run lint`; `npm run typecheck`;
  `npm run test` (1046/1049, 3 pre-existing skips — `fxLiveSmoke.test.ts`,
  gated and never touching the live provider); `npm run build`;
  `npm run test:e2e` (559/564, 5 pre-existing skips); `npm run
  test:e2e:dev-auth` (8/8); `npm run test:security:auth-boundary` (18/18);
  `npm audit --omit=dev` (only the already-accepted `GHSA-qwww-vcr4-c8h2`
  React Router advisory; `noReactRouterRsc.test.ts` stays green).

### Scope discipline

FX calculations, monetary precision, decimal-string/BigInt, FX provenance,
the existing `fx_rates` cache, the cooldown rule, provider/blend source
ordering, the public payload of the function (beyond the errors already
defined in 5S.7c.1), general authentication, financial tables, historical
RLS policies, historical migrations, CAPTCHA, SMTP, MFA, and passwords are
all untouched. Cache hit → zero quota; cooldown skip → zero quota; every
real provider attempt → one unit; provider failure → the unit stays
consumed; an exceeded limit → 429 + `Retry-After`; an RPC failure → 503
fail-closed; no raw error ever reaches a response; no automatic retry was
ever hidden anywhere. **Nothing was applied to or deployed on `moneiro-dev`,
saveflow, or production — this stage is local-only by design.**

## 5S.7c.1d — local FX mock fails closed — NOT YET REMOTE

**Status: implemented and verified against the local Supabase stack only.
No migration, no config.toml change, no deploy — this stage only isolates a
local test fixture that never leaves the local Docker network.**

### The HIGH finding this stage closes

A read-only audit (5S.7c.1c) found `supabase/functions/fxmockprovider-localtest`
had **zero runtime defense of its own**. `supabase functions deploy` — bare,
no function name — deploys every function under `supabase/functions/`
(confirmed both via `supabase functions deploy --help` and current Supabase
docs); there is no ignore-file or config-flag mechanism to exclude one. The
mock carries `verify_jwt = false` (`supabase/config.toml`) because it must be
reachable by `fx-rates`' own unauthenticated server-to-server `fetch()`.
Combined: an accidental bare deploy would have made this function a public,
unauthenticated internet endpoint. The rest of 5S.7c.1b (the unified handler,
the `service_role` grants, RLS/`anon`/`authenticated` correctness, the local
HTTP and concurrency proofs) was independently confirmed sound and is
untouched here.

### The fail-closed gate

`fxmockprovider-localtest` now processes **nothing** — not even far enough to
reveal it is an FX mock — unless every one of these holds, checked before any
payload or provider-response logic runs:

1. `FX_LOCAL_TEST_MODE === '1'` in the function's own environment;
2. `FX_LOCAL_MOCK_TOKEN` is present in that same environment — there is no
   default, fallback, or hardcoded value anywhere in the file: if the env var
   is absent, there is nothing to compare against, full stop;
3. that token is at least 32 characters (a coarse "was this really
   generated" proxy, not a real entropy measurement);
4. the incoming request carries the **identical** value in a dedicated
   internal header, `x-moneiro-local-fx-token` — never a query string, URL
   segment, or body field (the function never even calls `req.json()`/
   `req.text()`).

Any other case returns a bare, generic `{"status":404,"message":"not
found"}` — indistinguishable from "route not found," never revealing that
this is a mock, a provider, or which condition failed. The token comparison
is a manual constant-time compare (not perfectly timing-safe — the length
check still short-circuits — but this compares a per-run ephemeral local-dev
value, not a production secret under a real network-timing threat model, so
a fixed-length-hash comparison would be over-engineering). The function never
calls `console.*` anywhere, so the token can never reach a log.

`fx-rates` only ever sends that header when it is genuinely talking to the
local override: `isLocalMockProvider` is derived from
`resolveProviderBaseUrl()`'s own return value (`providerBase !==
OFFICIAL_PROVIDER_BASE_URL`) — reusing the already-computed FX_LOCAL_TEST_MODE
+ loopback-hostname decision rather than re-checking it a second time, which
would have reintroduced exactly the kind of duplicated decision logic
5S.7c.1b eliminated — combined with a present `FX_LOCAL_MOCK_TOKEN` read only
from `fx-rates`' own environment. The client can never supply a token,
override the provider URL, or otherwise influence this path; the token never
enters the public payload, the HTTP response, any URL, any log, the cache, or
the database.

### Token generation, transmission, and cleanup

`security-tests-fx/localSupabase.ts` adds `generateEphemeralToken()`
(`node:crypto` `randomBytes(32).toString('hex')` — 256 bits, fresh every
call, never a constant). Each test run generates one token and writes it,
alongside `FX_LOCAL_TEST_MODE` and the loopback `FX_PROVIDER_BASE_URL`, into
one `--env-file` (`supabase functions serve`'s own documented flag —
confirmed via `--help`, not guessed) that both `fx-rates` and the mock read
from the same served environment. The temp file lives in the OS temp
directory and is always removed via the existing `envFile.cleanup()` path;
normal process exit/`afterAll` teardown already covered this pattern from
5S.7c.1b and needed no change. The token itself is never logged by any test
file, never written to any file this stage adds beyond that one temp
env-file, and never survives past the run that generated it.

### Direct proof (`security-tests-fx/fxMockGate.test.ts`, `npm run test:security:fx-mock-gate`)

Hits the mock **directly through Kong's external route**
(`<apiUrl>/functions/v1/fxmockprovider-localtest/...`) — the same path a real
internet client would use against an accidentally deployed function — never
through `fx-rates`, so the mock's own gate is proven independent of anything
`fx-rates` does. Three local boots, because the first two gate conditions are
fixed at container-boot time: **configured** (flag set, a real ephemeral
token) proves the per-request conditions — no header → 404; a wrong-but-
plausible-length header → 404; the correct header → a real 200 (Frankfurter-
shaped) for `EUR/USD` and a real 500 for the reserved failure pair `EUR/XXX`
(proving the full response logic only ever runs *after* the gate); the token
never appears in the response body or any header; a query-string token is
silently ignored, never accepted as an alternative. **No flag**: `FX_LOCAL_TEST_MODE`
never set at all → 404 even with a token that would otherwise be valid —
this is the direct proof that an accidental bare deploy (which would never
set these env vars) answers only 404. **Short token**: `FX_LOCAL_MOCK_TOKEN`
set but under the length threshold → 404 even sending that *exact* short
value as the header, proving this is a real length check, not "any truthy
value passes." A `docker rm -f` immediately followed by a new `functions
serve` can race Docker's own teardown under this file's six back-to-back
boots — one retry with a short settle delay (observed directly while
building this suite) absorbs that without weakening any assertion; stable
across repeated full runs.

Static guards (`src/features/fx/edgeFunctionParity.test.ts`, 13 new tests):
exactly one `[functions.*]` section exists in `config.toml` and it is the
mock's; `config.toml` never disables JWT verification for `fx-rates`; the
mock's `FX_LOCAL_MOCK_TOKEN` read has no hardcoded fallback; its length check
is a real numeric threshold; it reads the token only from the header, never
a query string or body; it never calls `console.*`; its 404 body never
mentions "mock"/"Frankfurter"/"token"/"fx-rates"; `fx-rates`' header-send is
gated on `isLocalMockProvider && localMockToken`, never unconditional; that
gate is derived from `resolveProviderBaseUrl()`'s result, not a second
FX_LOCAL_TEST_MODE/loopback check; `fx-rates` never reads a client-supplied
token/mock-flag/provider-override from the request body.

### Verified

- `fxMockGate.test.ts`: 10/10, direct HTTP against the real local stack
  (through Kong, never through `fx-rates`), confirmed stable across repeated
  clean runs.
- `edgeFunctionParity.test.ts`: 25/25 (12 from 5S.7c.1b + 13 new).
- `fxEdgeLocal.test.ts`: 5/5 — unchanged coverage, now exercising the real
  token-gated path end-to-end (a cache miss can only succeed because
  `fx-rates` correctly sent the header the mock required).
- `fxConcurrency.test.ts`: 3/3 — unaffected (never touches the mock).
- Local DB: unchanged — this stage adds no migration. `supabase db reset
  --local` still applies all 30 migrations cleanly; `supabase test db` —
  189/189 pgTAP tests, all 14 suites, identical to 5S.7c.1b.
- Full app suite: `npm run lint`; `npm run typecheck`; `npm run test`
  (1059/1062, 3 pre-existing skips — `fxLiveSmoke.test.ts`); `npm run build`;
  `npm run test:e2e` (559/564, 5 pre-existing skips); `npm run
  test:e2e:dev-auth` (8/8, `config.toml` restored byte-identical afterward);
  `npm run test:security:auth-boundary` (18/18); `npm audit --omit=dev`
  (only the already-accepted `GHSA-qwww-vcr4-c8h2`).

### Scope discipline

No migration, no RLS change, no quota function change, no 60/hour limit
change, no FX calculation/precision/cache/cooldown/provenance change, no
change to app authentication, CAPTCHA, SMTP, MFA, or any other Edge
Function. `supabase/config.toml` is unchanged from 5S.7c.1b (the mock's
`verify_jwt = false` section already existed; this stage adds no new
config.toml section — the token lives entirely in code + the ephemeral
`--env-file` the test harness writes and removes each run). Nothing
contacted Frankfurter, Cloudflare, `moneiro-dev`, saveflow, or production.
**Local is still exactly two migrations ahead of remote (30 vs. 28); nothing
new was applied or deployed anywhere.**

## 5S.7c.2 — FX provider rate limit activated on moneiro-dev — CLOSED

**Status: live on the target project. The two pending FX migrations are
applied and the real `fx-rates` function is deployed. The local mock
(`fxmockprovider-localtest`) was never deployed and does not exist remotely.
No other project, no Git push, no app deploy.**

Date: 2026-07-29. Target project: `moneiro-dev` (ref `ulfiviabgadeeusmyovx`),
confirmed as the sole linked project via `supabase projects list` before any
remote-affecting command ran; `saveflow` and every other project were
untouched throughout.

### Migrations applied

Exactly two, via `supabase db push` (no dry-run flag, the real command),
after a mandatory local preflight and an explicit manual confirmation:

1. `20260728202158_fx_provider_rate_limit.sql` — creates
   `fx_provider_rate_limits` (RLS enabled, deny-all policy for
   `authenticated`, no `anon`/`authenticated` grants) and
   `consume_fx_provider_quota()` (`SECURITY INVOKER`, `search_path = ''`,
   atomic fixed-window limiter, `EXECUTE` restricted to `service_role`).
2. `20260729105700_fx_rates_service_role_grants.sql` — grants `service_role`
   `SELECT`/`INSERT`/`UPDATE` on `fx_rates` and `fx_sync_state` (the gap the
   5S.7c.1 local audit found: `BYPASSRLS` bypasses row security, not table
   grants).

`supabase migration list --linked` confirmed local and remote both at 30
migrations before deploying anything further; `db push --dry-run` had
already confirmed these were the *only* two pending migrations, with nothing
else in the diff.

### `fx-rates` deployed — the mock was not

`supabase functions deploy fx-rates` (named explicitly, no `--env-file`, no
local env vars, no bare/all-functions deploy). Post-deploy
`supabase functions list` shows exactly one function on the project:
`fx-rates`, `ACTIVE`, `verify_jwt: true` (config unchanged from what was
already live), new version. `fxmockprovider-localtest` is absent from the
remote function list — it has never been deployed, by design (5S.7c.1c/1d).

### Remote DB state verified (catalog/grant checks, read-only)

- `fx_provider_rate_limits`: `PRIMARY KEY (user_id)`, `FOREIGN KEY (user_id)
  REFERENCES auth.users(id) ON DELETE CASCADE` — one row per user, enforced
  at the schema level, not just application logic.
- RLS enabled on `fx_provider_rate_limits`, `fx_rates`, `fx_sync_state`;
  `fx_provider_rate_limits` carries a single `PERMISSIVE` policy for
  `authenticated`/`SELECT` with `qual = false` (deny-all) and no
  `INSERT`/`UPDATE`/`DELETE` policy at all (denied by default under RLS).
  `anon`/`authenticated` hold zero table grants on it.
- `fx_rates`/`fx_sync_state`: `authenticated` retains its pre-existing
  `SELECT`-only grant, unchanged; `anon` still has none; `service_role` now
  has the intended `SELECT`/`INSERT`/`UPDATE` (the project's own baseline
  default privileges already extended further, which is pre-existing and
  outside this migration's scope).
- `consume_fx_provider_quota()`: `prosecdef = false` (`SECURITY INVOKER`,
  confirmed, not `DEFINER`), `proconfig = {search_path=""}`. `EXECUTE` grants
  are exactly `service_role` and the table owner (`postgres`) — no `PUBLIC`,
  `anon`, or `authenticated` entry.
- The optional transactional RPC smoke test (Section F) was marked **N/A**
  by design — the catalog/grant evidence above was already unambiguous, and
  a live call risked touching a real user row for no added certainty; the
  gate itself permits this substitution.

### Unauthenticated access check

Exactly one unauthenticated `GET` was sent to the live `fx-rates` endpoint.
Response: `401`, gateway-level `{"code":"UNAUTHORIZED_NO_AUTH_HEADER",
"message":"Missing authorization header"}` — rejected before reaching
function code, no SQL, stack trace, key, or other internal detail exposed.
No further requests were sent to the live endpoint; Frankfurter was never
contacted from this gate.

### Advisors (post-deploy, compared against known baseline)

- Security: one `WARN` — `auth_leaked_password_protection` (pre-existing
  project-wide Auth setting, unrelated to FX rate limiting) — the only
  finding, matching the "pre-existing findings only" acceptance criterion.
  No new security finding of any kind.
- Performance: a large set of pre-existing `unused_index` `INFO` findings
  spanning the whole schema (none introduced by either FX migration — the
  new `fx_provider_rate_limits` primary-key index is not among them).

### Local preflight (required before any remote write)

`supabase db reset --local` — 30/30 migrations clean. `supabase test db` —
189/189 pgTAP. `test:security:fx-edge-local` — 5/5.
`test:security:fx-concurrency` — 3/3, exactly 60 allowed / 20 denied.
`test:security:fx-mock-gate` — 10/10. `npm run lint`, `npm run typecheck`,
`npm run test` (1059/1062, 3 pre-existing skips), `npm run build` — all
clean. `git diff --check` clean; only `.claude/` untracked throughout.

### Scope discipline

No app deploy, no Git push, no change to `saveflow` or any other Supabase
project, no Cloudflare/Lemon Squeezy interaction, no volume traffic against
the live endpoint, no user created via `service_role`, no real user's token
or credentials used or displayed, no secret value or digest recorded in this
document. `moneiro-dev` (`ulfiviabgadeeusmyovx`) was the only remote system
touched, and only for the two named migrations and the single named function
deploy described above.

## 5S.8a — Lemon Squeezy billing hardening: remote Test Mode activation and end-to-end validation — CHECKOUT/WEBHOOK CLOSED; PORTAL & REFUND EXTERNAL RETEST PENDING

**Status: `lemon-squeezy-webhook`, `checkout-create`, and `portal-link` are
deployed and hardened on `moneiro-dev`. Checkout (Monthly and Annual) and
the downgrade lifecycle are verified end-to-end with real Lemon Squeezy Test
Mode traffic. Customer Portal and the refund lifecycle could not be
retested past a Lemon Squeezy-side store-activation gate — tracked as an
external blocker, never presented as verified. Live Mode was never
touched.**

Target project throughout: `moneiro-dev` (ref `ulfiviabgadeeusmyovx`),
re-confirmed as the sole linked project before every remote-affecting step;
`saveflow` and every other project were untouched.

### `lemon-squeezy-webhook` — server-to-server, HMAC-only

The raw request body is read exactly once and the `X-Signature`
HMAC-SHA256 header is verified against those exact bytes via Web Crypto
(`crypto.subtle.verify`) **before `JSON.parse` ever runs** — an invalid or
missing signature never reaches any parsing or business logic. Once
verified, the store id, variant id allowlist, and `test_mode` flag are all
checked against server-configured allowlists, fail-closed on any mismatch.
The internal RPC (`process_lemon_squeezy_webhook()`) claims idempotency via
a `UNIQUE` ledger constraint as its very first statement, runs as one
atomic transaction, and rolls back completely — including that ledger
claim — on any later failure, so a legitimate retry is reprocessed from
scratch rather than short-circuited. A structural composite foreign key and
explicit anti-remap checks prevent a Lemon Squeezy customer or subscription
id from ever being claimed by a second household. Every subscription-object
and invoice-object event orders strictly on the provider's own
`updated_at`, never on delivery time — proven against a real, deliberately
stale "Simulate event" delivery during 6C.1, which was correctly ignored as
out-of-order with zero state change. `verify_jwt = false` is justified
exclusively by this HMAC verification — there is no Supabase session for a
server-to-server caller to present, and no other authentication path exists
for this function.

### `checkout-create` — owner-only, server-resolved everything

Authenticates via the Supabase JWT (`admin.auth.getUser`), then resolves
the caller's role in `household_members` server-side; only `role = 'owner'`
proceeds, and a non-owner member gets the identical response as a caller
who is not a member at all (never reveals household existence). The Lemon
Squeezy variant is resolved entirely server-side from the client's
`billingPeriod` choice — price, variant, store, customer id, and redirect
url are never read from the request body. Every checkout is backed by an
atomic, advisory-lock-serialized `billing_checkout_intents` row with a
server-owned expiry, consumable by the webhook exactly once; a
DB-level partial unique index independently guarantees at most one live
intent per household even under real concurrency. CORS is a real,
server-configured origin allowlist — never a wildcard. `verify_jwt = true`
(the platform-managed default) — this function is called directly from an
authenticated browser session.

### `portal-link` — owner-only, database-resolved subscription

Same JWT + owner-only authorization model as `checkout-create`. The Lemon
Squeezy subscription id is resolved exclusively from Moneiro's own
`subscriptions` table — never from the caller — and a household with no
subscription on record gets a plain `404` without ever contacting Lemon
Squeezy. The returned portal url is validated (host, `https`, no embedded
credentials, JSON:API structure) before being trusted, then returned to the
client exactly once as the sole field of a successful response — **never
persisted to any table, never cached, and never logged** (the handler's own
tests assert zero `console.*` calls across a full successful run).
`verify_jwt = true`, same justification as `checkout-create`.

### Database / RLS / grants

All three billing RPC families (`process_lemon_squeezy_webhook`,
`reserve_checkout_intent`/`finalize_checkout_intent`/`fail_checkout_intent`/
`get_ready_checkout_intent`) are `SECURITY INVOKER`, `search_path = ''`, and
executable only by `service_role` — confirmed directly against deployed
catalog privileges, not assumed from source. `billing_customers`,
`subscriptions`, `subscription_webhook_events`, and
`billing_checkout_intents` all carry RLS with a deny-all policy for
`authenticated` on top of a full `REVOKE ALL` — the client never reads
these tables directly, only through `get_household_entitlements()` (the
one pre-existing, already-documented `SECURITY DEFINER` exception in this
schema). The only new grant this stage required was `service_role SELECT`
on `household_members`, needed so `checkout-create`/`portal-link` can
resolve ownership server-side — confirmed to remain read-only and to not
broaden what `anon`/`authenticated` can reach.

### Runtime remote — what was actually proven, and what was not

Proven, against real deployed infrastructure and, where applicable, real
Lemon Squeezy Test Mode traffic: unauthenticated/unsigned probes against
all three functions fail closed with zero database effect (6B.3b); a
genuinely HMAC-signed webhook is accepted and applied (6B.3c); a full
Monthly checkout and a fully household-isolated Annual checkout both
complete end-to-end with real Test Mode payment, correct entitlement
grants, and no cross-household contamination (6B.3c, 6B.3e); the complete
downgrade lifecycle — grace-period cancellation, correct rejection of a
stale simulated event, real expiration, Free-tier enforcement, and full
preservation of existing financial data — is verified against real webhook
deliveries (6C.1).

**Explicitly not presented as verified**: the Customer Portal's hosted page
and the refund webhook lifecycle. Both are blocked by the same class of
issue — a Lemon Squeezy Test Mode store-activation gate external to
Moneiro — confirmed, in both cases, to have produced **zero** local
database mutation before failing (6B.3e, 6C.2). These remain open until
Lemon Squeezy Support/store activation resolves the blocker; see the
external retest checklist in `docs/billing-architecture.md`.

### Confidentiality

No secret value or digest, no email, no customer name, no card detail, no
Lemon Squeezy id (customer/subscription/order), no household id, no project
ref beyond the already-public `moneiro-dev`/`ulfiviabgadeeusmyovx` pairing
already used throughout this document, no webhook payload, and no
checkout/portal URL is recorded anywhere in this entry.

## 5S.9a — Production security headers and CSP baseline — CLOSED (build artifact only, never deployed)

**Status: a real Content-Security-Policy and baseline HTTP response headers
now exist and are covered by static tests. This entry documents the origin
inventory the CSP is built from and its one documented exception. Nothing in
this entry was deployed anywhere — see "Zero deploy" below.**

### Mechanism

`public/_headers` (Cloudflare Pages' native response-headers format — a
plain-text file, no build plugin). Vite's default, unmodified `publicDir`
behavior copies everything under `public/` verbatim into `dist/` at build
time; a real `npm run build` in this etapa confirmed `dist/_headers` is
byte-identical to `public/_headers`. This file has no effect on `npm run
dev` (the Vite dev server never reads it) and applying it required no
deploy, no hosting change, and no DNS.

An HTML `<meta http-equiv="Content-Security-Policy">` tag — the mechanism
this etapa's own originating roadmap entry first sketched — was evaluated
and rejected: it can only ever deliver the CSP itself, and even then
silently ignores `frame-ancestors` per spec. It cannot deliver
`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, or
`Strict-Transport-Security` at all. `public/_headers` is the only mechanism
already available in this repo's toolchain able to satisfy the full header
set below.

### Origin inventory (read-only source audit, not a network trace)

Every third-party origin below was found by reading the actual call site,
not assumed:

- **Supabase** (`https://*.supabase.co`) — the SDK client
  (`src/lib/supabase/client.ts`) talks only HTTPS REST/Auth/Edge-Function
  endpoints under the project's own subdomain; the exact subdomain is a
  runtime env value (`VITE_SUPABASE_URL`), never hardcoded, hence the
  subdomain wildcard (scoped to `supabase.co`, never a bare `*`). No
  Supabase Storage or Realtime/WebSocket usage exists anywhere in `src/`
  (`.storage.`/`.channel(`/`realtime` all return zero matches) — `wss:`
  was deliberately **not** added, since nothing in the code opens one.
- **HaveIBeenPwned range API** (`https://api.pwnedpasswords.com`) — the F-03
  compensating control (`src/features/auth/pwnedPasswords.ts`), unchanged
  from its original documentation above.
- **Cloudflare Turnstile** (`https://challenges.cloudflare.com`) — the
  *active remote* CAPTCHA (5S.3c, closed). `turnstileLoader.ts` injects the
  official `/turnstile/v0/api.js` script at runtime (not present in
  `index.html`, only discoverable by reading the loader), and the widget it
  renders is a real iframe from the same origin — both `script-src` and
  `frame-src` allow it; this is the one third-party origin in this policy
  that is unconditionally live in production today, not flag-gated.
- **Tesseract.js CDN assets** (`https://cdn.jsdelivr.net`,
  `https://tessdata.projectnaptha.com`) — the receipt-OCR worker script,
  WASM core, and per-language `traineddata` (`src/features/receipts/ocr/ocrConfig.ts`).
  Gate 26 made the on-device flow a built-in Documents capability and removed
  `VITE_RECEIPT_SCAN_ENABLED`. The OCR chunk is still loaded only when a writer
  opens Capture; the CSP allows its static assets unconditionally so that
  starting the flow cannot fail because a build-time product flag drifted.
  `worker-src` carries the jsdelivr origin (the worker script load);
  `connect-src` carries both (the WASM/traineddata fetches performed by that
  worker).
- **Lemon Squeezy — deliberately absent from every directive.** Checkout and
  the customer portal are full-page `window.location.href` navigations and a
  `window.open` new tab respectively (`PlanSection.tsx`, documented in
  5S.8a/6B.2 above) — never an iframe, never a `fetch`/`XHR` from the
  browser. CSP's `connect-src`/`frame-src`/`script-src` do not govern
  top-level navigation or `window.open`, so no Lemon Squeezy origin belongs
  in this policy, and none was added — confirmed by a case-insensitive
  search of the finished CSP string for any Lemon Squeezy domain spelling.

### The one documented exception: `style-src 'unsafe-inline'`

A real production build was inspected (`dist/index.html`, `dist/assets/*`):
zero inline `<script>` tags, zero inline event-handler attributes, zero
`<style>` blocks — `script-src 'self'` (no CDN origin beyond Turnstile
above) needs no `unsafe-inline`/`unsafe-eval` exception at all. Inline
**style** is unavoidable: React's `style={{...}}` prop (used in shipped
code, e.g. `MobileNavigation.tsx`'s `--mobile-nav-h` custom property) sets
the DOM `style` attribute directly at runtime, which only `style-src
'unsafe-inline'` (there is no way to nonce or hash a value only known at
render time) permits. `script-src` carries no such exception anywhere in
the policy — verified by a static test asserting exactly one directive in
the whole CSP string contains `unsafe-inline`, and that it is `style-src`.

### `GHSA-qwww-vcr4-c8h2` — re-audited, not resolved

`npm audit` (read-only, no `--fix`, no dependency file touched) was re-run
in this etapa and reconfirms the finding first recorded in `noReactRouterRsc.test.ts`'s
own commentary (5S.1a) and `docs/security.md`'s earlier entry (lines 64-109
above): `react-router-dom` `7.18.0` (direct production dependency) pulls in
`react-router` inside the vulnerable `7.12.0 - 8.2.0` range. npm's own
suggested remediation, `npm audit fix --force`, would install
`react-router-dom@7.11.0` — a breaking **downgrade**, and notably not even
the documented real fix (`8.3.0`) — so it was **not run**; no
`package.json`/lockfile change was made in this etapa. This finding remains
an accepted, temporary, actively-guarded risk exactly as already documented
above; nothing about its status changed here. A formal re-evaluation
decision is out of this etapa's scope (tracked as Etapa 11 in
`docs/launch-roadmap.md`).

### Validation

19 new static tests (`src/test/securityHeaders.test.ts`) assert: the
`/*` path block exists; the required directives (`default-src`,
`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`,
`frame-ancestors 'none'`) are present; no directive anywhere contains a bare
`*` source; `script-src` never carries `unsafe-inline`/`unsafe-eval`;
exactly `style-src` carries the one documented `unsafe-inline` exception;
every origin in the inventory above is present in the directive it belongs
to; Lemon Squeezy is absent; and the five non-CSP headers
(`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`,
`Strict-Transport-Security`, `X-Frame-Options`) are all present with the
expected values. All tests read only `public/_headers` and `vite.config.ts`
from disk — no network access, no environment values. A real
`npm run build` was executed and its `dist/_headers` output diffed
byte-for-byte against `public/_headers` (identical). `npm run lint`,
`npm run typecheck`, and the full `npm test` suite were run green
afterward.

### Zero deploy

This entry documents a build artifact only. No Cloudflare Pages project was
created or configured, no DNS record was touched, no Supabase remote call
was made, and no Lemon Squeezy dashboard/API was contacted. `public/_headers`
takes effect only once an actual Cloudflare Pages deploy exists — tracked as
part of Etapa 12 in `docs/launch-roadmap.md`, not this entry.

### Confidentiality

No secret value, project ref, Lemon Squeezy id, signed URL, QA account
detail, or local-environment value appears anywhere in `public/_headers`,
`src/test/securityHeaders.test.ts`, or this entry — every origin listed
above is a public, static vendor domain.

## 5S.9b — Camera-policy validation and production placeholder-page closeout — CLOSED

**Status: closes out the two items 5S.9a's own originating roadmap entry
left open. Both are now resolved; no follow-up remote/deploy action is
required for either.**

### Camera-policy audit

`Permissions-Policy: camera=()` (set in 5S.9a) denies the in-page camera
Permissions-Policy-controlled feature — the API surface that
`navigator.mediaDevices`/`getUserMedia`/`ImageCapture` and the camera
Permissions-API query use. An exhaustive source search (every `.ts`/`.tsx`
file under `src/`) found **zero** use of any of those anywhere in the
codebase. The receipt-capture flow
(`src/features/receipts/components/ReceiptCaptureModal.tsx`) uses only
`<input type="file" capture="environment">` — the browser's own native
camera/file chooser. That HTML `capture` attribute hands the entire
interaction to the OS/browser chrome outside the page's JavaScript context
and is **not** one of the features Permissions-Policy's `camera` directive
governs (that directive is specifically about in-page `MediaStream` access).
`camera=()` was therefore confirmed as already the correct, most-restrictive
value — **`public/_headers` was not modified**.

A new guard test (`src/test/securityHeaders.test.ts`, "camera policy —
linked to the real implementation") walks `src/` for
`navigator.mediaDevices`, `getUserMedia(`, and a camera Permissions-API
query, and fails the build the moment any of them is introduced — so this
conclusion can never go silently stale the way a one-time audit note could.
A companion test pins the current implementation's use of the `capture`
attribute directly in `ReceiptCaptureModal.tsx`, so the audit is tied to
the real file, not just asserted in prose.

### Production placeholder-page visibility

Reports and AI (`ReportsPage`/`AiPage`, both still literal `PagePlaceholder`
stubs — see `docs/billing-architecture.md`'s Free/Pro matrix) were, before
this entry, reachable from every navigation surface and by direct URL in
every build, including a real production build, with no indication the
feature wasn't real. Before Gate 26, Documents had the same exposure whenever
`VITE_RECEIPT_SCAN_ENABLED` was off (its then-default).

**Fix**: a single build-time flag, `showPlaceholderPages` (`src/lib/env.ts`,
`= !isProduction`, so `true` for the Vite dev server and for Vitest —
`PROD` is `false` in both — and `false` for any real `vite build`) now
gates:

- **Navigation** (`src/app/navigation.ts`): `filterNavItemsForBuild`, a
  pure, directly-unit-tested function, removes the `reports`/`ai` nav
  entries whenever `showPlaceholderPages` is false. Gate 26 later removed the
  Documents filter entirely, so the completed core destination is consumed
  identically by the desktop sidebar and mobile header menu.
- **Routing** (`src/app/routes.tsx`): `placeholderRouteElement`, also pure
  and directly tested, replaces the `/app/reports`/`/app/ai` route element
  with a synchronous `<Navigate to="/app/today" replace />` whenever
  `showPlaceholderPages` is false — no flash (no intermediate render of the
  placeholder before redirecting) and no loop (`/app/today` never redirects
  further).

**Historical Gate 7 artifact proof**: a real
`npm run build` was run and the resulting `dist/assets/index-*.js` was
inspected directly. The navigation filter's real logic is present verbatim
in the minified bundle
(`t.filter(n=>n.id==="documents"?e.receiptScanEnabled:n.id==="reports"||n.id==="ai"?e.showPlaceholderPages:!0)`).
Gate 26 supersedes only the Documents branch; Reports/AI retain
`showPlaceholderPages`. At Gate 7, the route-element helper
minified to
`function J0(t,e){return m.jsx(ri,{to:"/app/today",replace:!0})}` — the
minifier fully eliminated the placeholder-rendering branch at both of its
call sites, because `showPlaceholderPages` is a statically-`false` constant
in a real production build. This is stronger evidence than a live app load
would have given, and required no Supabase contact at all (a real browser
load of this app performs a session-bootstrap call on mount regardless of
route, which would have violated this etapa's zero-remote-contact rule —
build-artifact inspection was used specifically to avoid that).

Neither `ReportsPage`/`AiPage`/`DocumentsPage` nor their routes were
deleted — `dist/assets/` still contains their chunks — and every `/dev/*`
harness (`ReportsPageHarness`, `AiPageHarness`, etc., gated separately on
`import.meta.env.DEV`) is untouched and still reachable in development.
Plans and Settings, including the billing "Plan" section inside Settings,
were not touched by this change.

### Validation

`npm run lint`, `npm run typecheck`, and the full `npm test` suite
(148 files / 1395 tests, 3 pre-existing skips, zero regressions) were run
green after these changes, including new tests in
`src/app/navigation.test.ts`, `src/app/routes.test.tsx`, and the camera
addition to `src/test/securityHeaders.test.ts`. `npm run build` was run
twice (once to establish the "before" baseline, once after) and
`dist/_headers` was re-diffed against `public/_headers` — still identical,
confirming this etapa made no header change.

### Zero remote/deploy

No Supabase remote call, no Lemon Squeezy contact, no deploy, and no DNS
change was made or needed for either fix — both are pure build-time/client
logic. `public/_headers` is unchanged from 5S.9a.

### Confidentiality

No secret value, project ref, Lemon Squeezy id, signed URL, or
local-environment value appears anywhere in the changed files or this
entry.

## 5S.10a — Household data export: RLS-only reads, verified allowlist, real cross-household isolation proof — CLOSED

**Status: a real, owner-only household data export now exists
(`supabase/functions/export-household/index.ts` +
`src/features/dataExport/*`), per the contract `docs/data-lifecycle.md`
§ 3 defined. This entry records how it enforces its two hardest
guarantees — never reading past RLS, and never exporting billing/system
data — and how each was verified, not just asserted.**

### Authorization model

The household is resolved **only** from the authenticated caller's own
user id (`admin.from('household_members').select('household_id').eq('user_id', userId).eq('role', 'owner')`,
`export-household/index.ts`) — the request carries no household id field
of any kind, closing off IDOR at the request-shape level, not just at an
authorization-check level. A non-owner member and a user with no household
at all resolve to the exact same `403 forbidden` — this endpoint never
reveals which case applies, the same convention `checkout-create`'s
`not_owner` response already established (`docs/billing-architecture.md`).

### Two Supabase clients, deliberately never conflated

`admin` (service_role) is used **only** for that one owner-household
lookup — an authorization check, not a read of the household's actual
financial data. Every actual table read goes through `userClient`
(the Supabase anon key + the caller's own forwarded JWT — the identical
pattern `fx-rates/index.ts` already established for exactly this reason).
This means RLS enforces cross-household isolation for the export exactly
as it would for any other authenticated request from the browser — the
export path never has, and structurally cannot exercise, more read access
than the household's own owner already has.

### Verified with a real local Postgres, not just asserted

A new pgTAP file, `supabase/tests/household_export_rls.test.sql` (25
assertions), seeds two real households with two real owners and proves,
against a real local Postgres (`supabase test db`, Docker): each owner's
unfiltered `select *` on every representative exported table returns
**only** their own household's rows, never the other's; an explicit
attempt to read the other household's `household_id` returns zero rows
(IDOR refused); this holds in **both** directions (household A blocked
from B, and B independently blocked from A — proven separately, since one
direction passing doesn't imply the policy is symmetric); and it holds
even for `transaction_splits`, the one exported table with **no**
`household_id` column at all (scoped only via a join through
`transactions.household_id` — the export handler issues no filter for it
whatsoever, so this table's correctness rests entirely on RLS). All 457
pgTAP assertions repo-wide passed afterward — zero regression to any
existing RLS policy from this change. The local stack was stopped
immediately after (`supabase stop`) — no state left running.

### Field allowlist, not a blocklist

`src/features/dataExport/tables.ts` lists every exportable table's exact
columns explicitly (transcribed and verified against
`database.types.ts`'s real generated `Row` shapes for all 27 tables) —
the handler never does `select('*')` against a household table in
production. No billing table (`billing_customers`, `subscriptions`,
`billing_checkout_intents`, `subscription_webhook_events`) is ever in the
allowlist; every Lemon Squeezy identifier, checkout URL, webhook
signature, or rate-limit/security-internal column is structurally
unreachable, not filtered out after the fact. A dedicated test file,
`tables.test.ts`, asserts this allowlist property directly (no
`household_id`, no `auth.users`-actor-reference column, no
provider/secret-shaped column name, in any table's list) — a regression
here fails a fast unit test, not just a manual review.

### CSV/ZIP hardening

Every cell is passed through formula-injection neutralization (a leading
`=`/`+`/`-`/`@` is prefixed with `'`, the same mitigation Excel/Sheets/
LibreOffice honor) before CSV quoting — this app stores fully
user-controlled free text (merchant names, descriptions) that could
contain a formula trigger. The ZIP archive is built by a small,
hand-written, dependency-free writer (`zip.ts`, STORED/uncompressed
entries only — no DEFLATE) specifically so no new npm dependency was
needed on either the Deno side (which resolves `npm:` specifiers itself,
outside `package.json`) or the Node/Vitest side that also imports this
module — validated independently by opening a real generated archive with
Windows' own `System.IO.Compression.ZipFile` (.NET, unrelated to this
codebase), which extracted every entry correctly. Volume is bounded per
table (`MAX_ROWS_PER_TABLE = 20,000`) and fails the whole export closed
(`413`) on the first table that exceeds it — never a silently truncated
archive.

### Zero server-side persistence

The Edge Function streams the ZIP bytes directly in the HTTP response; no
Supabase Storage call, no temp file, no durable write of any kind exists
anywhere in this path — confirmed structurally
(`exportHandler.test.ts` pins `ExportHandlerDeps`'s exact method list:
`getUser`, `getOwnerHousehold`, `fetchTable`, `nowMs`, `appVersion` —
nothing resembling a write/upload/persist method exists to call). The
browser-side download uses a `blob:` object URL scoped to the tab, revoked
immediately after triggering the save — never a public or server-issued
URL.

### Validation

`npm run lint`, `npm run typecheck`, and the full `npm test` suite (153
files / 1461 tests, 3 pre-existing skips, zero regressions) were run green.
`npm run build` succeeded; the export code ships inside the existing
lazy-loaded Settings chunk, no new top-level chunk.

### Zero remote/deploy

No Supabase **remote** project was touched at any point. RLS isolation was
verified against a **local** Postgres instance only (Docker via
`supabase start`/`supabase test db`), stopped again immediately after. No
Lemon Squeezy contact, no deploy, no DNS change.

### Confidentiality

No secret value, project ref, Lemon Squeezy id, signed URL, real household
id, or local-environment value appears anywhere in the changed files, the
pgTAP fixture (synthetic UUIDs only), or this entry.

## 5S.10b — Household export hardening: bounded resources, service_role eliminated, deterministic ordering — CLOSED

**Status: a pre-deploy hardening audit of 5S.10a's export found and closed
real gaps — no cumulative resource bound existed (only a per-table one),
and a service_role client was in use where it turned out not to be
needed. Both are fixed; deletion functionality is unaffected (none
exists yet).**

### The gap this audit found

The original implementation (5S.10a) bounded only a single table's row
count (`MAX_ROWS_PER_TABLE = 20,000`) before serializing it into memory.
Nothing bounded the sum across all 27 tables, nor the total uncompressed
CSV text size, nor the final archive size — a household with, say,
15,000 rows in every table would pass every individual per-table check
while still producing an unbounded-in-practice in-memory export. Separately,
the owner-household lookup used a `service_role` client
(`supabase/functions/export-household/index.ts`'s original `admin`
client) — matching `checkout-create`'s/`portal-link`'s own precedent for
that exact kind of privileged authorization check, but a closer look at
the underlying RLS policies showed it wasn't actually necessary here.

### Four independent, cumulative resource bounds (`src/features/dataExport/exportHandler.ts`)

- `MAX_ROWS_PER_TABLE = 20,000` (unchanged).
- `MAX_TOTAL_ROWS = 200,000` — the running sum across every table,
  checked immediately after each table's own fetch.
- `MAX_UNCOMPRESSED_BYTES = 200 MiB` — the running sum of every CSV
  file's UTF-8 byte length, checked immediately after each table's CSV is
  built (so a single pathologically large field value in even the first
  table is caught before any further table is ever fetched).
- `MAX_ZIP_BYTES = 200 MiB` — a distinct, independently-verified check on
  the final assembled archive.

Each check fails the whole export closed (`413`, `reason:
'export_too_large'`, an internal-only `limit` discriminator
distinguishing which of the four tripped — never surfaced to the client)
and **stops immediately** — no table beyond the one that trips a limit is
ever fetched, and the ZIP is never assembled once any check has failed.
The manifest now also records the exact limit values enforced for that
export (`ManifestLimits` in `manifest.ts`), so a real archive is
self-documenting about what bounds were live when it was generated.

### `service_role` eliminated from this Edge Function entirely

Re-reading the RLS policies this audit itself is grounded in:
`household_members_select` restricts every row to `user_id = auth.uid()`
(`finance_core.sql:292-294`) and `households_select` already allows a
member to read their own household (`finance_core.sql:255-266`). Both
queries the owner-lookup needs therefore return identically scoped
results whether run as `service_role` or as the caller's own forwarded
JWT — so `userClient` (anon key + `Authorization: Bearer <caller JWT>`)
now performs the JWT verification (`auth.getUser(jwt)`, the same
anon-keyed-client pattern `fx-rates/index.ts` already uses), the owner
lookup, **and** every exported-table read. **No
`SUPABASE_SERVICE_ROLE_KEY` is read anywhere in
`export-household/index.ts` any more, and no second, more-privileged
Supabase client is ever constructed** — verified structurally by a new
test file, `exportEdgeFunctionParity.test.ts` (12 assertions, reading the
real Deno entrypoint's source text the same way `edgeFunctionParity.test.ts`
already does for `fx-rates`), not just asserted in prose.

### Deterministic ordering

Every table query now carries `.order('created_at').order('id')` — a
meaningful primary key present on all 27 exported tables, with each
table's own PK as an exact tiebreaker — so two exports of the same
unchanged data are now byte-for-byte identical, not just row-set-identical.
Previously no `ORDER BY` was specified at all, meaning Postgres/PostgREST
carried no ordering guarantee whatsoever between two calls.

### Validation

19 new/updated tests in `exportHandler.test.ts` (per-table, cumulative-rows,
cumulative-bytes via one deliberately oversized field value, the
independent zip-bytes check, the manifest recording the real limit
values, and a mid-export thrown error propagating rather than ever
returning a partial `200`), 12 new tests in
`exportEdgeFunctionParity.test.ts`, 2 new tests in `csv.test.ts`
(multiline field values, mixed null/undefined values, both verified to
never desynchronize the CSV column grid). The full repository suite (154
files / 1480 tests, 3 pre-existing skips) and the real local-Postgres
pgTAP suite (`supabase test db`, 457 assertions across 19 files, including
the unchanged `household_export_rls.test.sql`) were both re-run green
after these changes — RLS isolation itself required no change and is
unaffected by this hardening pass, confirmed by re-running its own proof
rather than assuming it still holds.

### Zero remote/deploy

Local Supabase (Docker) was started for pgTAP re-validation and stopped
immediately after (`supabase stop`) — no state left running. No Supabase
remote project was touched, no Lemon Squeezy contact, no deploy, no DNS
change, no `npm install`/`update`/`fix` (zero new dependency — the
hardening is pure application logic).

### Confidentiality

No secret value, project ref, Lemon Squeezy id, signed URL, real household
id, or local-environment value appears anywhere in the changed files or
this entry.

## 5S.10c — Household export: real pagination and hosted-runtime-sized budgets — CLOSED

**Status: 5S.10b's own bounds (200,000 rows / 200 MiB) were only ever
validated against local Docker, which has neither Supabase's HOSTED Edge
Function memory cap (256 MB) nor its CPU cap (2s/request). A dedicated
pre-deploy audit found the real gap this closes: every table was still
read via ONE unbounded `select().limit(N)` call — up to 20,001 rows in a
single PostgREST round trip for the widest table — never true pagination.
That single request alone could plausibly exhaust the 2s CPU budget before
this function's own logic even started. Now closed with real keyset
pagination and budgets sized for the actual hosted constraints.**

### The gap

`fetchTableViaUserClient` (5S.10b's version) issued exactly one
`select(...).limit(MAX_ROWS_PER_TABLE + 1)` per table — correctly bounded
in row COUNT, but not in the cost of the single request producing that
count. A hosted PostgREST instance planning, executing, and serializing up
to 20,001 rows × 43 columns (`debt_details`, this schema's widest table)
in one response is a real risk to the 2-second-per-request CPU ceiling —
independent of, and not mitigated by, the row/byte/archive caps 5S.10b
already had.

### Real keyset pagination (never OFFSET)

Every table is now read via `fetchPageViaUserClient`
(`supabase/functions/export-household/index.ts`), at most `PAGE_SIZE =
500` rows per PostgREST request, using PostgREST's documented keyset idiom
— `or=(created_at.gt.X,and(created_at.eq.X,id.gt.Y))` — never `OFFSET`
(which re-scans every already-returned row on each page, and can skip or
duplicate rows entirely under concurrent writes; keyset pagination on a
strictly ordered, unique key does neither). The cursor for each next page
comes only from the last row of the previous page — never client-supplied,
never re-derived from anything but a row this function itself already
read. `exportHandler.ts`'s orchestration (`ExportHandlerDeps.fetchPage`)
loops per table until a page shorter than `PAGE_SIZE` signals "no more
rows," with a `MAX_PAGES_PER_TABLE` structural safety net guarding against
a pathological cursor bug turning into an infinite loop.

### Budgets re-sized for the real hosted ceiling (256 MB / 2s CPU)

- `MAX_ROWS_PER_TABLE` / `MAX_TOTAL_ROWS`: `200,000` → **`25,000`**
  (both, kept equal — a single table can never structurally exceed the
  whole export's own cumulative budget).
- `MAX_UNCOMPRESSED_BYTES`: `200 MiB` → **`24 MiB`** (÷ 25,000 rows ≈
  1,007 bytes/row headroom — generously above this schema's actual widest
  realistic row width).
- `MAX_ZIP_BYTES`: `200 MiB` → **`32 MiB`** (kept above the uncompressed
  cap on purpose — STORED entries add only small, fixed per-entry
  overhead — so the two remain independent, separately-justified checks,
  not one hiding behind the other).

Full numeric justification for each figure is in
`src/features/dataExport/exportHandler.ts`'s own doc comment (not
duplicated here to avoid the two drifting apart).

### The ZIP archive budget is now enforced INCREMENTALLY inside the writer

5S.10b's `MAX_ZIP_BYTES` check ran only after `buildZip` had already fully
assembled the archive in memory — correct in outcome, but the allocation
itself was already the risk on a 256 MB budget. `zip.ts`'s `buildZip` now
accepts an optional `maxBytes` and throws `ZipBudgetExceededError` the
moment the running size crosses it, entry by entry — **before** the final
`concat()` calls that would otherwise allocate one large merged buffer for
an archive already known to be over budget. `exportHandler.ts`'s own
final-length check remains as the authoritative exact-byte gate; the
incremental one exists purely to avoid the large allocation, not to be the
last word on the precise bound.

### Memory hygiene: pages and rows released as soon as they're no longer needed

CSV serialization is now built incrementally per page
(`csv.ts`'s new `csvHeaderRow`/`csvDataRows`, split out of the old
`rowsToCsv`) rather than accumulating a full table's raw row objects and
its full CSV text simultaneously — each page's row array is converted to
its CSV text and then goes out of scope, so at most one page's worth of
raw rows is ever held alongside the (much smaller) growing CSV string for
that table.

### The precise consistency guarantee — stated, not assumed

This was never a single transactional snapshot (a household's data spans
27 independently-read tables, several of them now spanning multiple
page-fetches too), but 5S.10a/5S.10b never said so explicitly. The
manifest now carries a `consistencyNote` field spelling out exactly what
is and isn't guaranteed: each table (and, within it, each page) is read
independently while the export runs; a row changed during generation may
be reflected in a pre- or post-change state depending on timing; a row
inserted with a `created_at` that sorts before a point a table has already
scanned past could be missed entirely. This is an accepted trade-off for a
personal-data export (not a financial reconciliation feature), documented
rather than silently assumed — see `docs/data-lifecycle.md` § 7.

### Authorization — unchanged from 5S.10b, re-verified

Still exactly one Supabase client (`userClient`, anon key + the caller's
own forwarded JWT) for JWT verification, the owner lookup, AND every page
of every table — no `service_role` anywhere in this file, re-confirmed by
`exportEdgeFunctionParity.test.ts`'s existing structural tests, extended
with new checks specific to this etapa (real `.or()` keyset filter used,
no `.range()`/OFFSET pagination, `deps.fetchPage` wired instead of the
retired `deps.fetchTable`). `verify_jwt` stays at its default (`true` —
still no `[functions.export-household]` section in `config.toml`). RLS
applies identically to every single page request, not just a hypothetical
first one.

### Validation

A NEW real local-HTTP suite,
`security-tests-data/exportHouseholdEdgeLocal.test.ts` (run via
`npm run test:security:export-edge-local`, mirroring 6B.2's
`checkoutPortalEdgeLocal.test.ts` pattern exactly): a real household,
bulk-seeded with 1,501 real `accounts` rows (3 full 500-row pages + 1
short page — the exact shape this etapa's own unit tests already covered
with mocks, now proven against a REAL `supabase functions serve`-hosted
function and REAL PostgREST/RLS), exported over real HTTP, the real
returned ZIP parsed, and asserted: every one of the 1,501 rows present
exactly once (zero duplicates, zero omissions), the manifest's row count
and `pageSize` match, and a second, small, separate household's export
contains only ITS OWN 2 rows — cross-household isolation proven from both
directions over real HTTP, not merely re-asserted from the pgTAP layer.
27 new/updated unit tests in `exportHandler.test.ts` (pagination
completeness, exact-page-size-multiple termination, cursor advancement,
a second-page error propagating, `too_many_pages` safety net), 8 new in
`zip.test.ts` (incremental budget enforcement, exact-boundary byte math),
4 new in `exportEdgeFunctionParity.test.ts`. Full repo suite and the
existing pgTAP suite (`household_export_rls.test.sql` unaffected — RLS
itself was not touched) were both re-run green.

### Zero remote/deploy

Local Supabase (Docker) was started for the new real-HTTP suite and pgTAP
re-validation, and stopped immediately after. No Supabase remote project
was touched, no Lemon Squeezy contact, no deploy, no DNS change, no
`npm install`/`update`/`fix` (the new local-only test dependencies are all
already-present packages — `@supabase/supabase-js`, already a direct
dependency — reused exactly as `checkoutPortalEdgeLocal.test.ts` already
does; the new `vitest.security.data.config.ts` and the `package.json`
script entry are configuration, not new packages).

### Confidentiality

No secret value, project ref, Lemon Squeezy id, signed URL, or
local-environment value appears anywhere in the changed files, the new
local-only test fixture (synthetic emails/passwords, never committed
anywhere real), or this entry.

## 5S.10d — Household export activated on moneiro-dev, owner call verified remote — CLOSED

**Status: `export-household` (5S.10a/b/c) is now deployed to the
`moneiro-dev` project (dev/test tier, never production). Deployment and
verification were both strictly scoped: exactly one function
(`supabase functions deploy export-household`, no other function
touched), read-only pre/post checks, and a single real owner call —
no code, schema, or other function changed as part of this activation.**

### Deployment scope

`supabase functions deploy export-household` was the only mutating
command run. Before and after, `fx-rates`, `checkout-create`,
`portal-link`, and `lemon-squeezy-webhook` were confirmed to have an
identical content hash and `updated_at` to their pre-deploy baseline —
zero accidental redeploy. `export-household` itself: `status: ACTIVE`,
`verify_jwt: true` (the project default — no `[functions.export-household]`
override in `config.toml`), version 1 throughout (no redeploy occurred
during this etapa). No new secret was required: the function reads only
the platform's built-in `SUPABASE_URL`/`SUPABASE_ANON_KEY` plus the
already-existing `MONEIRO_ALLOWED_ORIGINS` secret (shared with
`checkout-create`/`portal-link`); `MONEIRO_APP_VERSION` is absent remotely
but the code falls back to a literal default, so its absence is not a
gap. No `service_role` client exists in the deployed code (unchanged from
5S.10b/c — re-confirmed by reading the deployed source, not re-asserted
from memory).

### Unauthenticated remote probes

Before any real credential was used, three requests were made directly
against the deployed function with no account and no valid session:
an `OPTIONS` preflight from `Origin: http://localhost:5173` returned
`204` with `Access-Control-Allow-Origin: http://localhost:5173` (the
existing origin-allowlist mechanism, unchanged) — confirming CORS is
correctly scoped to an approved origin, not `*`; a `POST` with no
`Authorization` header returned `401`; a `POST` with a syntactically
JWT-shaped but invalid token returned `401`. No 5xx of any kind. DB row
counts (see below) were re-verified byte-identical immediately after
these three probes.

### Real owner call — remote evidence

The repo owner authenticated manually (their own real session — never a
QA/service credential provided to or used by this process) into the
`moneiro-dev` project's QA Monthly household, opened Settings, and
clicked "Export your data" exactly once; the browser downloaded a ZIP.
This process never triggered that call, never read the Authorization
header/JWT/response body/ZIP contents, and never opened the downloaded
file — the archive itself was not inspected as part of this entry.
What **was** verified, read-only, via the project's edge-function logs:
exactly one `OPTIONS 204` immediately followed (~1.2s later, matching a
genuine multi-page export's execution time) by exactly one `POST 200` —
no duplicate call, no retry, no other request in that window. This is
the first genuinely remote, real-HTTP, real-JWT proof this function has
had; everything in 5S.10a/b/c was local-Docker or fully mocked.

**What this does and does not prove**: the log evidence proves the
deployed function was reached over real HTTP by a real authenticated
request and returned `200` with no server-side error. It does **not**
re-verify archive contents, CRC integrity, or cross-household isolation
under remote conditions — those remain proven only by the local evidence
in 5S.10c (real 1,501-row/3-page pagination, real cross-household
isolation, an independent `.NET` ZIP-reader check), which this entry
does not re-run and does not claim to have re-run against production
data.

### Database integrity

Before deploy, before the owner call, and after the owner call, the same
read-only query was run against `moneiro-dev`: total row counts for
`households`, `profiles`, `billing_customers`, `subscriptions`,
`billing_checkout_intents`, `subscription_webhook_events`, plus, for
every one of the 27 exportable tables, a per-household row count summed
into a table-level total and a non-reversible digest (never a raw
`household_id` or row). All three captures were identical — the export
call inserted, updated, archived, or deleted zero rows anywhere,
including in the two pre-existing households (QA Monthly, which
performed the export, and QA Annual, which did not) and in every billing
table. No temporary table, background job, Storage object, or persistent
URL was created — the function's code path returns the ZIP bytes
directly in the HTTP response and never calls any Storage/persistence
API, confirmed by reading the deployed source rather than inferred.

### Scope explicitly not covered by this entry

This activation is **export only**, on the **dev/test project**. It does
not deploy anything to a production project (none is linked to this
repo), does not deploy any frontend/DNS change, and does not implement
or activate account/household deletion (7C.2a/7C.2b/7C.2c, still
architecture-only per `docs/data-lifecycle.md` § 4) — deletion still
needs a human decision on active-subscription/billing-retention handling
before any implementation begins.

### Zero remote mutation beyond the one authorized deploy

No `db push`, no migration, no `secrets set`/`unset`, no Lemon Squeezy
contact, no other function deploy, no `npm install`/`update`/`fix`, no
Git push. The local Supabase Docker stack was not started for this
entry (no code, SQL, or test changed — only documentation).

### Confidentiality

No Authorization header, JWT, email, user id, household id, IP address,
response body, ZIP content, financial value, secret value, or full
project/function URL appears anywhere in this entry or was displayed
during this etapa's execution — only HTTP methods, status codes,
approximate UTC timestamps, and aggregate/digest-form row counts.

## 5S.11a — Account-deletion eligibility gate: read-only, JWT-protected, fail-closed — CLOSED

**Status: a new Edge Function, `account-deletion-status`, tells an owner
whether their household currently qualifies for account deletion. It is
strictly read-only — no code path in this gate deletes, disables, or
mutates anything. Real account/household deletion (`auth.admin.deleteUser()`,
any tombstone) does not exist yet; this is the eligibility check that a
future destructive etapa (7C.2b) will sit behind.**

### Authorization

`verify_jwt=true` (the project default — no `[functions.account-deletion-status]`
override in `config.toml`, matching `export-household`/`checkout-create`/
`portal-link`). The caller is verified through Supabase Auth
(`userClient.auth.getUser(jwt)`), never a bare JWT decode. The household is
derived **entirely server-side** from the caller's own `household_members`
row — the function accepts no request body at all (confirmed by a
structural test: no `req.json()`/`req.text()` call exists anywhere in the
file), so no `user_id`/`household_id` can be supplied by the client under
any circumstance. `user_metadata` is never read for authorization.

### The one deliberate service_role read, and why it's unavoidable

Every other read in this function goes through `userClient` (anon key +
the caller's own forwarded JWT), relying on RLS or a SECURITY DEFINER
RPC's own membership check — the same discipline `export-household`
already established (5S.10a/b). This function is the first to also need a
**narrowly-scoped `service_role` client**, for exactly one query: counting
a household's total members (`select('id', { count: 'exact', head: true })`
— a bare integer, never row content).

This is structural, not a convenience shortcut:
`household_members_select`'s RLS policy is `user_id = (select auth.uid())`
(`finance_core.sql:292-294`) — it restricts **every** caller, including a
household's own owner, to their own single row. There is no RLS-scoped
query that can answer "how many members does this household have" for
anyone. This is the identical reason `checkout-create`/`portal-link`
already needed a service_role `household_members` read
(`20260730142000_household_members_service_role_grant.sql`) — no new grant
was required. A dedicated real local-Postgres pgTAP proof
(`account_deletion_eligibility_rls.test.sql`) seeds a genuine second
member into a household and confirms the owner's own unfiltered
`household_members` select still returns only their own row (count 1, not
2) — proving this isn't a theoretical justification but the actual,
verified RLS behavior. A structural test
(`accountDeletionEdgeFunctionParity.test.ts`) independently confirms
`SUPABASE_SERVICE_ROLE_KEY` is read in exactly one place in the source
file, and that the admin client is never used inside `getUser`/
`getOwnMembership`/`getEntitlements`.

### Single source of truth for billing state

The eligibility policy never re-derives the Free/Pro/grace-period status
matrix. It consumes `get_household_entitlements()` — the same
SECURITY DEFINER RPC every other gate in this app already reads from —
and interprets only its resolved `plan`/`status`/`effective_until`
output. `get_household_entitlements()` itself independently re-verifies
the caller's membership in the household id it's given (raises `P0001`
otherwise) — proven directly by pgTAP (a household-A caller attempting
`get_household_entitlements(household-B-id)` is rejected by the RPC
itself, not merely prevented by this handler always passing the caller's
own id).

### Approved policy (docs/data-lifecycle.md § 8 items 2 and 7, now resolved)

Hard-block, always — never an "acknowledge and proceed" path, never a
time-boxed grace-hold state:
- Free plan, or a subscription the RPC resolves to Free (expired, unpaid,
  no subscription at all, or `cancelled` past its own grace period) →
  eligible.
- A status the RPC resolves to Pro (`active`/`on_trial`/`past_due`/Pro-
  `paused`) → blocked, `active_subscription`.
- `cancelled` still inside its grace period (RPC still resolves `plan='pro'`,
  with a real `effective_until`) → blocked, `grace_period`, until that date.
- More than one household member → blocked, `multiple_members` (real,
  service_role-counted — never assumed to always be 1).
- A non-owner caller → blocked, `not_owner`, before any member-count or
  billing read even runs.

### Fail-closed on any ambiguity — a deliberate divergence from the display-only entitlements client

`entitlementsService.ts`'s own `fromRow()` fails an unrecognized `plan`
value closed to `'free'` — safe for what it does, a read-only UI badge.
This gate's handler (`deletionEligibilityHandler.ts`) makes the opposite
choice on purpose: an unrecognized plan/status value, a failed
entitlements read, or a failed member-count read all resolve to
`eligible: false` (`inconsistent_billing`/`entitlement_unavailable`,
`requiresSupport: true`), never to a silent "eligible" default. A
destructive gate defaulting toward permissiveness on ambiguous input would
be the wrong direction to fail in.

### Response contract — zero PII, seven stable reason codes

`eligible` (boolean), `reason` (one of exactly seven stable codes:
`eligible`, `active_subscription`, `grace_period`, `multiple_members`,
`not_owner`, `inconsistent_billing`, `entitlement_unavailable` — locked by
a dedicated contract-stability unit test), `plan`, `subscriptionStatus`/
`effectiveUntil` (present only when meaningful — e.g. never for
`not_owner`), `memberCount` (present only when actually computed — never
for a non-owner, who structurally cannot have triggered the service_role
read), `requiresSupport`. Never a user id, household id, email, IP, or
Lemon Squeezy/provider customer/subscription id — verified both by a
dedicated unit test asserting no forbidden key name appears in any
returned result across every policy branch, and by a structural test
confirming the Edge Function's own success response is built entirely
from the imported handler's typed result (no independently-written
literal response object exists in the Deno entrypoint for the 200 case).

### Re-authentication contract — documented, deliberately NOT implemented

A future destructive endpoint (7C.2b) must not rely on the JWT already in
hand: the user re-enters their password, the endpoint uses the JWT from
the **resulting** `signInWithPassword()` call, checks `amr` for a recent
(≤10 minutes recommended) `password` method — never `iat` alone, since a
background token refresh produces a new `iat` without the user having
re-authenticated — and validates the JWT's `session_id` against
`auth.sessions`, rejecting any token missing one or whose session no
longer exists. This closes the window where, after a real deletion,
refresh tokens/sessions are revoked but an already-issued JWT can remain
valid until its own `exp`. Confirmed via a repo-wide grep as part of this
etapa's own audit: nothing in this codebase reads `amr`, `session_id`, or
queries `auth.sessions` today — this is new work for a future etapa, not
an extension of an existing pattern. No password is requested or stored
by this etapa.

### Frontend

`DeleteAccountSection.tsx` (Settings) — unlike `ExportSection`/`PlanSection`'s
owner-only-hide pattern, this renders for **every** authenticated user,
since a non-owner needs to be told why they can't act. Always shows a
reminder + link to the existing export section first. The "eligible"
state's own button is rendered `disabled`, with **no `onClick` handler
wired at all** — not merely visually disabled, structurally inert. The
"active_subscription" state reuses the exact same `getPortalLink()`
service call `PlanSection`'s own "Manage subscription" button already
uses (no second implementation), falling back to a generic
contact-support message if the portal call itself fails — no fabricated
support email/link is introduced anywhere, since none exists in this
codebase yet.

### Teste

25 unit tests (`deletionEligibilityHandler.test.ts`, mocked deps — every
policy branch from the approved decision table, both `throws_ok`-style
fail-closed paths, the reason-code contract-stability test, the
zero-PII-in-response sweep across every branch, a check that the deps
interface itself exposes no write/delete/mutate method by name), 14
structural tests (`accountDeletionEdgeFunctionParity.test.ts` — exactly
two `createClient` calls, `SUPABASE_SERVICE_ROLE_KEY` read in exactly one
place and never inside the three userClient-only deps methods, the
service_role read scoped to a `head:true` count query only, zero
`req.json()`/`req.text()`, zero `user_metadata`, zero insert/update/
upsert/delete/`auth.admin.deleteUser`, `verify_jwt` default preserved),
16 component tests (`DeleteAccountSection.test.tsx` — every reason state,
the export-link reminder, the non-clickable eligible-state button, the
real portal-link reuse and its failure fallback, en/ro parity), and 11
real local-Postgres pgTAP assertions
(`account_deletion_eligibility_rls.test.sql`, run via `supabase test db`):
`get_household_entitlements()` itself rejects a cross-household call for
both directions (household A ↔ B), and `household_members_select`'s RLS
genuinely restricts a caller (owner or non-owner member alike) to only
their own row even when a real second member row exists in their own
household. Full repository suite (157 files / 1551 tests, 1 pre-existing
skip) and the full local pgTAP suite (468 assertions / 20 files,
including the unaffected `household_export_rls.test.sql` and the new file
above) both re-run green.

### Zero remote/deploy

Local Supabase (Docker) was started for pgTAP re-validation and the
existing `checkoutPortalEdgeLocal.test.ts` regression check (confirming
this etapa's read of the shared `household_members` table caused no
regression to functions that already depend on it), then stopped
(`supabase stop`) — no state left running. No Supabase remote project was
touched, no Lemon Squeezy contact, no deploy, no DNS change, no
`npm install`/`update`/`fix` (zero new dependency).

### Confidentiality

No secret value, project ref, Lemon Squeezy id, real household/user id,
email, or local-environment credential value appears anywhere in the
changed files or this entry — every fixture (pgTAP and unit-test) uses
synthetic, clearly-marked-test data.

## 5S.11b — Real account-deletion backend: empirically-proven safe order, idempotent two-phase saga, session-bound re-auth, PII-free tombstone — CLOSED, LOCAL ONLY

**Status: the real, destructive `delete-account` Edge Function now exists
— `auth.admin.deleteUser()` plus a full household-data cascade, gated
behind the eligibility policy 5S.11a already established, a real
re-authentication/session check, and a two-phase idempotent saga. It
exists and is proven **only locally** — not deployed, not reachable by
any UI yet (`DeleteAccountSection.tsx` is unchanged: read-only, its
"eligible" button still has no click handler).**

### The pre-code audit — three things proven empirically, not just reasoned

This etapa's own gate required proving three specific properties against
a real local stack before any destructive code was written:

1. **Safe delete order is not optional.** Four tables have a direct,
   non-deferrable `RESTRICT` FK to `auth.users` — `bank_statement_imports.
   imported_by`, `receipts.created_by`, `receipt_audit_events.actor`,
   `statement_import_profiles.created_by` — while also cascading from
   `households` via `household_id`. A real household seeded with a row in
   all four was used to test `auth.admin.deleteUser()` **alone** (no
   prior household delete): it **failed with a real foreign-key
   violation**, reproducibly. The same fixture, with `DELETE FROM
   households` issued first and `auth.admin.deleteUser()` called only
   afterward, **succeeded cleanly**. Postgres's own RI-trigger firing
   order across multiple FKs referencing the same table is not guaranteed
   to complete a CASCADE before a sibling RESTRICT check runs — this is
   exactly that failure mode, observed directly, not inferred from
   documentation. `finalize_account_deletion()` therefore deletes only
   the household; `delete-account/index.ts` calls the real Auth Admin API
   as a separate, strictly-later step.
2. **`getClaims()`/`getUser()` success is not proof of a live session.** A
   real `signInWithPassword()` + `getClaims()` call confirmed `amr`
   (`[{method:'password', timestamp}]`) and `session_id` are genuinely
   populated in this project's local JWTs (`@supabase/auth-js@2.110.8`'s
   `getClaims()`, for this project's HS256-signed tokens, internally falls
   back to a real `getUser()` network round trip). Separately confirmed,
   directly: calling `getClaims()`/`getUser()` on that SAME access token
   **still succeeds** after `signOut()`, and independently still succeeds
   after a real `auth.admin.deleteUser()` in at least one observed
   sequence — a JWT's signature/expiry validity is not tied to session or
   account existence. What DOES correctly and consistently catch both
   cases: `auth.sessions` itself — the session row is deleted immediately
   on sign-out and cascades away on user deletion, confirmed directly.
   This is why the real destructive check is `session_id` existence in
   `auth.sessions`, via the new SECURITY DEFINER function
   `public.verify_active_session(session_id, user_id)` — never JWT
   validity alone.
3. **`pg_cron` is really available.** `CREATE EXTENSION pg_cron` plus a
   real `cron.schedule()`/`cron.job`/`cron.unschedule()` round trip
   succeeded directly against this project's local Postgres 17 image,
   confirmed before the migration was written, not assumed from the
   Postgres major version alone.

None of the three forced a hard-stop (`DELETION ATOMICITY BLOCKED`/
`REAUTH CONTRACT BLOCKED`/`TOMBSTONE RETENTION BLOCKED`), but finding (1)
changed the actual implementation from what a purely textual FK-graph
read would have suggested was already safe.

### Authorization and re-authentication

`verify_jwt=true` (default). `POST` only, real CORS allowlist (unchanged
mechanism). Body must be exactly `{"confirmation":"DELETE"}` — any other
shape or value is `400`, before any mutation. Before any mutation:
`getUser(jwt)`, then `getClaims(jwt)` (wrapped in `try`/`catch` — proven
empirically that a malformed token can make `getClaims()` throw
synchronously rather than return a graceful `{error}`), checking `amr`
for a `password`-method entry timestamped within the last 10 minutes
(never `iat` alone — a token refresh produces a new `iat` without
re-authentication), then `session_id` validated against `auth.sessions`
via `verify_active_session()`. Zero `user_id`/`household_id` accepted
from the client anywhere — both are derived server-side, the household
via the caller's own RLS-scoped `household_members` row (same pattern as
5S.11a/`export-household`).

### Atomicity — an idempotent two-phase saga, explicitly not a fabricated transaction

No claim of one atomic transaction spanning a SQL statement and an
external Auth Admin HTTP call is made — that is not possible, and this
entry does not pretend otherwise.
- **Phase 1** (`finalize_account_deletion()`, `SECURITY DEFINER`, one
  real Postgres transaction, advisory-lock-serialized via
  `pg_advisory_xact_lock(hashtext(household_id::text),
  hashtext('account_deletion'))` — the exact same lock-key convention
  `reserve_checkout_intent()`/the webhook RPC already use, reused rather
  than invented): re-verifies owner, exactly-one-member, and Free plan
  (via `household_plan_snapshot()` directly, never
  `get_household_entitlements()` — that RPC's own membership check reads
  `auth.uid()`, which is not meaningfully set for a service_role-invoked
  call; calling the lower-level function is safe here specifically
  because ownership was already independently verified, above), then
  records the caller-supplied, already-HMAC-computed tombstones, then
  deletes the household (cascading every household-scoped table). All of
  it commits, or (any failed recheck, any error) none of it does.
- **Phase 2** (the real `auth.admin.deleteUser()` call): strictly after
  Phase 1 commits. GoTrue returns a 404-shaped error for an
  already-deleted user, which `deleteAuthUser`'s own deps implementation
  treats as success — this is what makes Phase 2 naturally idempotent.
- **The "Phase 1 already done" signal was originally the schema's own
  state** — the absence of a `household_members` row for the caller.
  ***Superseded by 5S.11c below***: that same absence is also what a user
  who never started deletion looks like, an unsafe signal to authorize a
  destructive retry on its own — replaced by a durable marker table.
- **Concurrency**: two simultaneous real HTTP delete requests for the
  same real household converged to exactly one clean deletion — proven
  directly, real HTTP, real Postgres, real Auth Admin API.

### The recheck — never trusts an earlier read

`finalize_account_deletion()` re-verifies owner/member-count/Free-plan
from scratch, inside its own transaction, immediately before the delete
— never relies on 5S.11a's own (potentially stale) eligibility response.
Any concurrent change is caught here with zero mutation, using the same
reason codes as 5S.11a where applicable, plus a defensive
`inconsistent_billing` for a plan value `household_plan_snapshot()`
should structurally never return.

### The tombstone — PII-free, HMAC-based, max 90 days, really cleaned up

`public.account_deletion_tombstones`: `resource_type`
(`'ls_customer'|'ls_subscription'`), `resource_id_hmac` (64-hex HMAC-
SHA256, `CHECK`-enforced format), `hash_version`, `test_mode`,
`created_at`, `expires_at` (`CHECK (expires_at <= created_at + interval
'90 days')`). RLS enabled, every client privilege revoked,
`service_role`-only select/insert. The HMAC is computed **only** in Edge
Function code (`crypto.subtle`, both `webhookHandler.ts`'s `computeHmac`
and `delete-account/index.ts`'s `hmacHex` — independently, sign vs.
verify-shaped, same algorithm), keyed by
`MONEIRO_DELETION_TOMBSTONE_SECRET` — a secret that is **never**
`LEMON_SQUEEZY_WEBHOOK_SECRET` reused, exists only as an Edge Function
environment variable, and is never written to this database — only the
one-way hash output is. No user id, household id, email, name, or raw
Lemon Squeezy id is ever stored. Physical cleanup: a real `pg_cron` job
(`purge-expired-deletion-tombstones`, daily 03:00 UTC →
`purge_expired_deletion_tombstones()`), confirmed schedulable per the
pre-code audit above; `cron.schedule()` on an existing job name updates
it in place, so re-running the migration is idempotent.

### The tombstone-aware webhook — never weakens signature verification

`process_lemon_squeezy_webhook()` gained exactly one new check
(***originally positioned immediately after its existing idempotency-
ledger claim — see 5S.11c below for why this was moved before the claim
instead***), BEFORE any event-name routing: if the event's `customer_id_hmac`/
`subscription_id_hmac` (computed by `webhookHandler.ts` from whichever
raw id the event's own payload carries — every currently-handled event
type carries `ls_subscription_id`) matches a live, unexpired tombstone,
return `'ignored_deleted_subject'` — `200`, zero mutation — before the
event-name routing would otherwise raise "unknown ls_subscription_id" for
a genuinely-deleted subscription (which would otherwise mean a permanent
500/retry loop from Lemon Squeezy's own side). Proven directly, real
local HTTP: a correctly-signed webhook for a real, just-tombstoned
subscription returns `200 ignored_deleted_subject`; a **badly-signed**
request for that SAME subject still returns `401` — the tombstone check
never runs before signature verification, and can only turn an
otherwise-erroring event into a safe no-op, never bypass authentication.
A missing `MONEIRO_DELETION_TOMBSTONE_SECRET` degrades the webhook's own
tombstone check to a no-op (both hashes `null`, nothing ever matches) —
deliberately different from `delete-account`'s own `computeHmac`, which
fails the WHOLE deletion request closed if that secret is missing, since
an outbound tombstone write must never be silently weak, unlike an
inbound safety net that can safely degrade to "not yet applied." All 13
pre-existing `webhookEdgeLocal.test.ts` real-HTTP tests re-ran green,
confirming zero regression to the webhook's existing behavior.

### What this entry does not claim

No Lemon Squeezy API call of any kind (unchanged — still zero, anywhere
in this codebase). No legal-compliance assertion — the 90-day tombstone
retention is an engineering choice for webhook-ledger idempotency, not a
GDPR/CCPA statement. A JWT issued before deletion can remain
cryptographically valid until its own `exp` — documented, not eliminated;
`delete-account` itself is not fooled by this (its own `session_id`
check closes the gap for itself), but a stale JWT could still pass
signature checks at OTHER endpoints until natural expiry (RLS still
denies real access regardless, since the underlying data is gone). No UI
exists yet that can reach this endpoint. Nothing here is deployed
anywhere.

### Teste

31 unit tests (`deleteAccountHandler.test.ts`, mocked deps — every auth/
re-auth/billing/idempotency/failure-injection branch, a reason-code
contract-stability check, a zero-PII-in-response sweep), 18 structural
tests (`deleteAccountEdgeFunctionParity.test.ts` — exactly two Supabase
clients, `getClaims()` wrapped in try/catch, Phase 1/Phase 2 ordering,
zero client-supplied ids, zero direct Lemon Squeezy fetch, zero PII in
any constructed response), 5 new webhook-tombstone-HMAC tests
(`webhookHandler.test.ts`, each hash independently re-verified against
Node's own `createHmac`), and 9 real local-HTTP tests
(`security-tests-data/deleteAccountEdgeLocal.test.ts`, run via
`npm run test:security:delete-account-edge-local`): the full real
deletion (every seeded table across both CASCADE-only and all four
RESTRICT-toward-`auth.users` tables, profile/household/membership, local
billing rows, real `auth.users`/`auth.sessions`, a fully untouched
control household, real tombstones with independently-verified HMACs, a
real tombstone-aware webhook resolving `ignored_deleted_subject`, and a
badly-signed request for that subject still 401ing), `active_subscription`/
`grace_period`/`multiple_members`/`not_owner` blocks, a wrong
confirmation body, and real concurrency — all 9 passed. 11 pgTAP
assertions from 5S.11a re-ran unaffected (this etapa touched no RLS
policy). Full repository suite (159 files / 1605 tests) and the full
local pgTAP suite (468 assertions / 20 files) both re-ran green;
`supabase db advisors --local` reported zero issues.

### Zero remote/deploy

Local Supabase (Docker) was used for every real test in this entry and
stopped (`supabase stop`) again after. No Supabase remote project was
touched, no Lemon Squeezy contact, no deploy, no DNS change, no
`npm install`/`update`/`fix`. Every deleted user in every test was a
synthetic `@example.test` fixture created fresh for that specific test
run; zero real users, zero remote data, anywhere.

### Confidentiality

No secret value, project ref, Lemon Squeezy id, real household/user id,
email, or local-environment credential value appears anywhere in the
changed files or this entry — every fixture (pgTAP, unit-test, and the
real local-HTTP suite) uses synthetic, clearly-marked-test data, and
every test's own fixtures were confirmed cleaned up (or removed via a
follow-up cleanup pass, documented in this etapa's own report) before
this entry was written.

## 5S.11c — Deletion saga hardening: tombstone lookup moved before the ledger claim, durable retry marker replaces membership-absence inference — CLOSED, LOCAL ONLY

**Status: two safety gaps in 5S.11b's own design, fixed before any UI is
built on top of it. Nothing here is deployed; every test ran against
local Docker only, stack stopped afterward.**

### Gap 1 — a tombstoned webhook event still reached the ledger

5S.11b's tombstone check ran AFTER `insert into subscription_webhook_events`
had already claimed the event — a tombstoned subject still correctly
no-opped (`ignored_deleted_subject`, zero further mutation), but the raw
`resource_id` and the request's own `ls_signature` were still written to
that ledger row first. A narrow but real gap: data about a subject the
system is specifically supposed to have forgotten was still persisted.
Fixed: the tombstone lookup in `process_lemon_squeezy_webhook()` now runs
immediately after the null-argument guard, strictly before the ledger
insert. Proven directly, real local HTTP
(`security-tests-data/deleteAccountEdgeLocal.test.ts`): after a
tombstoned delivery, zero ledger rows exist by `ls_signature` and zero by
raw `resource_id`; an identical duplicate delivery of the same tombstoned
event independently repeats `ignored_deleted_subject` (never `duplicate`
— nothing was ever claimed to deduplicate against). Signature
verification is unaffected — it runs in Deno, before this RPC is ever
invoked, so a badly-signed request for a tombstoned subject still 401s
before the tombstone lookup runs at all. A separate real-HTTP test proves
an already-EXPIRED tombstone row does NOT short-circuit a still-live
subscription's normal processing (`expires_at > now()` is enforced, not
merely present).

### Gap 2 — Phase 2 retry inferred from an ambiguous signal

5S.11b treated "no `household_members` row for this caller" as proof
Phase 1 had already run. That signal cannot distinguish a genuine retry
from a user who never had a household, or never initiated deletion at
all — using it to authorize skipping straight to the destructive Phase 2
(`auth.admin.deleteUser()`) was an unsafe inference from absence, not a
positive proof of prior action. Fixed by adding a durable marker table:

```
create table public.account_deletion_operations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  operation_id uuid not null default gen_random_uuid() unique,
  state text not null default 'prepared' check (state = 'prepared'),
  prepared_at timestamptz not null default now(),
  attempt_count integer not null default 0,
  last_error_code text  -- short fixed code only, never a raw message
);
```

RLS enabled; `revoke all ... from anon, authenticated`; `service_role`-
only `select`/`insert`/`update`; zero frontend exposure. Zero email,
household id, Lemon Squeezy id, financial data, payload, password, token,
or session id is ever stored — only that Phase 1 committed for this exact
`user_id`. The row is inserted by `finalize_account_deletion()` itself,
inside the SAME transaction as the advisory lock, the eligibility
recheck, the tombstone inserts, and `DELETE FROM households` — so its
existence is proof of a full Phase 1 commit, never an inference from
something else's absence. Proven directly against a real local Postgres
instance: a blocked attempt (e.g. `active_subscription`) leaves zero
marker rows (the whole transaction rolled back, household still exists);
a successful Phase 1 leaves exactly one; after a real
`auth.admin.deleteUser()` call the marker is gone automatically via
`ON DELETE CASCADE` from `auth.users` — no explicit cleanup code.

`delete-account`'s orchestration now checks `getPreparedOperation(userId)`
(reads `account_deletion_operations` via the `admin` service_role client,
scoped by `user_id`) before anything else:
- **Marker absent** → look up the caller's own membership. Membership
  also absent → new, distinct, fail-closed `409 inconsistent_deletion_state`,
  zero mutation — this is what replaces the old ambiguous inference.
  Membership present → normal fresh Phase 1, as in 5S.11b.
- **Marker present** → Phase 1 is skipped entirely (never re-run, never a
  duplicate tombstone); the request proceeds straight to Phase 2 only.
- A Phase 2 failure calls the new `record_deletion_attempt_failure(user_id,
  error_code)` RPC (atomic `attempt_count` increment + a short fixed
  error code; a safe no-op if the marker is already gone) wrapped in
  `try`/`catch` in `delete-account/index.ts` — this call is best-effort
  observability only and can never mask or change the outer `500` the
  handler already returns regardless of its outcome.

### Re-authentication policy on retry — smallest attack surface, by explicit choice

Every call to `delete-account` — a fresh delete request or a
marker-present retry alike — requires the identical fresh AMR
(`password`-method, ≤10 minutes) and active `session_id` check. There is
no separate "is this retry legitimate enough to skip re-auth" path: one
uniform authorization bar for the entire endpoint, so the marker's role
is strictly limited to "should Phase 1 run again," never "should this
caller be trusted without fresh proof of identity." This was a deliberate
choice among alternatives (e.g. exempting marker-present retries from
re-auth) made specifically because it minimizes the number of distinct
authorization code paths this destructive endpoint has to get right.
Proven directly (`deleteAccountHandler.test.ts`): a retry request with an
expired or missing AMR still returns `403 reauth_required`, and
`deleteAuthUser` is never invoked.

### Concurrency and failure injection — proven, not just reasoned

Real HTTP, real local Postgres, real Auth Admin API
(`security-tests-data/deleteAccountEdgeLocal.test.ts`): two simultaneous
retries against the same pre-existing marker converge to exactly one
`auth.users` deletion and zero leftover marker rows afterward, with every
response either `200` or a clean `401` — never a `500`, never a
duplicated Phase 2 attempt. A marker-present retry against a household
whose owner already lost membership (the exact "Phase 1 committed, Phase
2 never ran" scenario) was reproduced directly — by calling
`finalize_account_deletion()` once via the RPC as a real prior Phase 1,
then issuing a genuine second HTTP request — and completes cleanly,
touching Phase 2 only.

### Migration

`supabase/migrations/20260803114552_harden_account_deletion_saga.sql`,
created only via `supabase migration new harden_account_deletion_saga`
(never a retroactive edit of 5S.11b's own migration). Adds
`account_deletion_operations`, `record_deletion_attempt_failure()`, and
`CREATE OR REPLACE`s both `finalize_account_deletion()` (adds the marker
insert, byte-for-byte-unchanged otherwise) and
`process_lemon_squeezy_webhook()` (tombstone check moved earlier; every
other branch reproduced unchanged). Applied cleanly via a real
`supabase db reset --local` from a fresh database, alongside every
pre-existing migration.

### What this entry does not claim

No change to who can be deleted or under what billing/membership
conditions — 5S.11b's own eligibility rules are untouched. No change to
the tombstone's own retention/HMAC/no-legal-compliance posture (still
5S.11b, unmodified). No UI exists yet that can reach this endpoint.
Nothing here is deployed anywhere.

### Teste

`deleteAccountHandler.test.ts` grew from 31 to 36 unit tests (marker-
based retry branches, the `inconsistent_deletion_state` reason code, the
reauth-on-retry contract, `recordDeletionAttemptFailure` call assertions).
`deleteAccountEdgeFunctionParity.test.ts` grew from 18 to 22 structural
tests (`getPreparedOperation` reads via `admin` not `userClient`, scoped
by `user_id`; `recordDeletionAttemptFailure` wrapped in try/catch and
calls the dedicated RPC, not a raw table update).
`security-tests-data/deleteAccountEdgeLocal.test.ts` grew from 9 to 13
real local-HTTP tests: the full-deletion test now also asserts the ledger
stays empty (by signature and by raw resource id) across the original
tombstoned delivery and an identical duplicate; a new test proves an
expired tombstone does not short-circuit a still-live subscription's
normal processing; three new tests cover `inconsistent_deletion_state`,
marker-present-retry-skips-Phase-1, and two-simultaneous-retries. All 13
pre-existing `security-tests-billing/webhookEdgeLocal.test.ts` tests
re-ran green, confirming zero regression from the reordering. Full
repository suite (159 files / 1614 tests), the full local pgTAP suite
(468 assertions / 20 files, re-run after a real `supabase db reset
--local` applying the new migration cleanly), `npm run build`, and
`supabase db advisors --local` (zero issues) all passed afterward.

### Zero remote/deploy

Local Supabase (Docker) was used for every real test in this entry and
stopped (`supabase stop`) again after. No Supabase remote project was
touched, no Lemon Squeezy contact, no deploy, no DNS change, no
`npm install`/`update`/`fix`. Every deleted user in every test was a
synthetic `@example.test` fixture created fresh for that test run; a
final `supabase db reset --local` cleared all residual local fixtures
before the stack was stopped.

### Confidentiality

No secret value, project ref, Lemon Squeezy id, real household/user id,
email, or local-environment credential value appears anywhere in the
changed files or this entry.

## 5S.11d — Deletion confirmation UI: real re-authentication, explicit fresh-token header, session cleanup — CLOSED, LOCAL ONLY (Docker-dependent live E2E not yet run)

**Status: `DeleteAccountSection.tsx`'s "eligible" button now opens a real,
destructive confirmation dialog wired to 5S.11b/5S.11c's own backend.
Nothing here is deployed. Unit/component tests, lint, typecheck, and the
production build all passed. The new local-only Playwright suite was
authored and statically verified but could not be executed live in the
authoring environment — its Docker daemon would not start.**

### The password never reaches `delete-account`

`DeleteAccountDialog.tsx` collects a password and the confirmation phrase
in local component state only. Submitting calls
`deleteAccountService.ts`'s `reauthenticate(email, password,
captchaToken?)` — a genuinely fresh `getSupabaseClient().auth
.signInWithPassword()` call, never a reuse of the already-authenticated
session — and the password is never referenced again afterward: it is
cleared from state on the very next line, before the result is even
inspected, and on every exit path (close, error, success, unmount).
`deleteAccount(accessToken)` — the actual call to the destructive
`delete-account` Edge Function — takes only the resulting access token as
its argument; nothing that reaches it can carry a password. Proven
directly (`deleteAccountService.test.ts`, `DeleteAccountDialog.test.tsx`):
the password appears in the `signInWithPassword` call and nowhere in any
`functions.invoke('delete-account', ...)` call, in any form, across every
success/error/CAPTCHA/double-click branch tested.

### The fresh token, not the ambient session, is what `delete-account` sees

`reauthenticate()`'s resulting `access_token` is passed to
`deleteAccount()`, which calls `functions.invoke('delete-account',
{headers: {Authorization: \`Bearer ${accessToken}\`}, body:
{confirmation: 'DELETE'}})`. This matters because 5S.11b's own backend
requires the JWT it verifies to carry a `password`-method `amr` entry
timestamped within the last 10 minutes (`hasRecentPasswordReauth`) —
the shared Supabase client's own ambient session (still the one from
whenever the user originally signed in, possibly hours earlier) would
fail that check. Confirmed against the installed
`@supabase/functions-js`'s own `invoke()` implementation
(`FunctionsClient.js`): header precedence is
`Object.assign({}, _headers, this.headers, headers)` — the invoke-level
`headers` argument is applied LAST and always wins over whatever
Authorization header the client's own `this.headers` would otherwise
attach from its ambient session. The explicit header is not a
convenience — it is the only way this call can ever satisfy the
backend's own re-authentication contract.

### Session cleanup on success — no new cache-clearing mechanism

On success, the dialog calls the *existing* `authService.signOut()` (via
`useAuth`), which is the identical call every other sign-out path in this
app already uses. `AuthProvider`'s own pre-existing `SIGNED_OUT` listener
(Security Gate 5S.5a) already runs `queryClient.clear()` on that event —
this etapa introduces no second, parallel cache-clearing mechanism.
`navigate('/auth/sign-in', {replace: true})` runs only after `signOut()`
resolves, and only as a `replace` (not a `push`), so browser Back can
never return to a since-deleted, now-unauthenticated `/app/*` page;
`ProtectedRoute` independently redirects away the moment `status` flips
to `unauthenticated` regardless.

### CAPTCHA follows the exact existing contract, adds no new gate

`captchaEnabled`/`TurnstileWidget` are reused exactly as `SignInPage.tsx`
already wires them: when enabled, `reauthenticate()` is not called at all
until a token is present, and the widget resets after every attempt
(success or failure) via its existing `reset()` handle.
**Correction (Etapa 7C.2d)**: this entry's own earlier text, and
5S.3a/5S.3b's, both stated CAPTCHA was "not yet enabled on any remote
Supabase project" — discovered false during 7C.2d's real remote QA test:
`signInWithPassword` against `moneiro-dev` genuinely requires a Turnstile
token today (`captcha protection: request disallowed`). The dialog's
CAPTCHA branch is therefore the REAL, live path on `moneiro-dev`, not a
disabled one — proven directly: the repo owner solved a real Turnstile
challenge in the real `DeleteAccountDialog` UI, and the resulting token
was consumed automatically by `reauthenticate()`, exactly as designed.

### Reason-code mapping — no raw backend string ever reaches the UI

Every one of `delete-account`'s eleven documented client-visible reason
codes maps to a distinct, translated (ro/en) message
(`BLOCKING_REASON_KEY` plus explicit branches for
`invalid_confirmation`/`reauth_required`/`session_invalid`/
`missing_token`/`invalid_token`); anything else — including the
backend's own internal `generic_failure`, which this dialog never
special-cases — falls back to a generic message. A "blocking" subset
(`not_owner`, `multiple_members`, `active_subscription`,
`inconsistent_billing`, `grace_period`, `inconsistent_deletion_state`)
re-fetches the Settings page's own eligibility query (`onBlocked`) so a
account whose real state changed between page-load and the delete attempt
(e.g. a subscription that just renewed) reflects that immediately — never
a stale "eligible" button left showing after a real backend rejection.

### Teste

- `deleteAccountService.test.ts` — 21 unit tests.
- `DeleteAccountDialog.test.tsx` — 32 component tests.
- `DeleteAccountSection.test.tsx` — 21 component tests (rewritten to mock
  `useAuth`, per this repo's own established pattern in `guards.test.tsx`,
  now that the section renders a component that calls it).
- Full repository suite: 161 files / 1672 tests, all green. `npm run
  lint`, `npm run typecheck`, `npm run build`, and `git diff --check` all
  passed.
- **New, local-only, not yet executed live**:
  `e2e-account-deletion-local/accountDeletion.spec.ts` (10 tests, via
  `npm run test:e2e:account-deletion-local` →
  `scripts/run-account-deletion-local-e2e.mjs` →
  `playwright.account-deletion-local.config.ts`) — real local Supabase,
  real Auth, real `delete-account`/`account-deletion-status`/
  `export-household` Edge Functions served via `supabase functions serve
  --env-file` (never the CLI's own default edge runtime, which lacks
  `MONEIRO_ALLOWED_ORIGINS`/`MONEIRO_DELETION_TOMBSTONE_SECRET`). Covers
  export (one ZIP, zero mutation), the eligible happy path (wrong
  password/phrase both block; the correct pair deletes everything and
  Back/direct-nav never restores the session), all four reachable
  blocking states, cross-household isolation, and a real UI-driven
  Phase-2-only retry after a simulated prepared-Phase-1 state.
  `inconsistent_deletion_state` is deliberately not exercised through the
  UI (no client-reachable path produces it; already proven at the HTTP
  layer by `security-tests-data/deleteAccountEdgeLocal.test.ts`).
  **This suite did not run in the authoring environment — Docker Desktop's
  daemon would not start there.** `npx playwright test --config
  playwright.account-deletion-local.config.ts --list` confirms all 10
  tests parse and are collected correctly, and `eslint` is clean on every
  new file, but neither substitutes for an actual live run. It must be
  run via `npm run test:e2e:account-deletion-local` on a machine with a
  working Docker install before this entry's local coverage is considered
  independently proven, not just written.

### Zero remote/deploy

No Supabase remote project was touched, no Lemon Squeezy contact, no
deploy, no DNS change, no `npm install`/`update`/`fix`, no `git push`.
`.claude/` (pre-existing, untracked) was not read or modified.

### Confidentiality

No secret value, project ref, Lemon Squeezy id, real household/user id,
email, or local-environment credential value appears anywhere in the
changed files or this entry. The Playwright suite's own local tombstone
secret (`account-deletion-e2e-local-tombstone-secret-do-not-reuse`) is a
clearly-labeled, non-secret, local-only placeholder — same convention
`security-tests-data/deleteAccountEdgeLocal.test.ts` already uses.

## 5S.11e — Account deletion activated on moneiro-dev, real QA deletion verified — CLOSED, DEV/TEST ONLY

**Status: `account-deletion-status` and `delete-account` are now live on
`moneiro-dev` (dev/test tier — no production project exists), alongside a
tombstone-aware redeploy of `lemon-squeezy-webhook`. A real, sacrificial
QA account was created, correctly deleted through the real UI with a
real solved Cloudflare Turnstile challenge, and independently verified
gone at every layer this feature touches.**

### Scope discipline

Exactly two migrations applied (`add_account_deletion_backend`,
`harden_account_deletion_saga` — the same SQL bodies already reviewed in
5S.11b/5S.11c, applied via `apply_migration`, timestamped at apply time
rather than preserving the local files' own timestamps). This divergence
was NOT cosmetic — `db push --linked --dry-run` genuinely disagreed with
local state as a result, refusing outright with
`LegacyDbPushMissingLocalError`. It was fixed for real in Etapa 7C.2e
(`docs/data-lifecycle.md` § 7) via `supabase migration repair` — a pure
tracking-table edit, zero SQL re-executed, zero schema/data/function
touched, verified against an identical before/after snapshot of every
count and every Edge Function hash. The local migration files themselves
were never renamed or edited. Exactly three functions touched, via `supabase functions deploy`
— the same tool every prior successful deploy on this project used.
Before and after, `fx-rates`/`checkout-create`/`portal-link`/
`export-household` were confirmed to keep an identical content hash AND
`updated_at` — zero accidental redeploy of anything outside this etapa's
authorized scope. `get_advisors` (security) showed zero new findings.

### The tombstone secret was generated and set without ever being observed

`MONEIRO_DELETION_TOMBSTONE_SECRET` was confirmed absent (`supabase
secrets list`), generated as 32 cryptographically random bytes directly
into a temp `.env` file by a Node one-liner (the value never passed
through any command argument, any tool output, or this document), set via
`supabase secrets set --env-file`, confirmed present afterward by name
only (`supabase secrets list` shows a digest, never the real value), and
the temp file was deleted immediately after use.

### CAPTCHA: discovered genuinely enabled, never bypassed

The real remote QA test attempt hit a real, previously-undocumented fact:
`signInWithPassword` against `moneiro-dev` requires a Cloudflare Turnstile
token (`captcha protection: request disallowed (no captcha_token
found)`). This corrects 5S.3a's and this file's own earlier "not yet
enabled on remote" statements — see that entry's own added correction
note. Consistent with this project's own standing rule (never bypass
CAPTCHA, never fabricate a token, never disable it without explicit
human authorization): the orchestrating process stopped immediately at
this exact point, cleaned up the one QA fixture it had already created
(never touched past `createUser` — no household/data existed for it), and
asked the repo owner how to proceed. The repo owner chose to solve the
real challenge themselves: `npm run dev` was started locally with
`.env.local`'s own already-configured `VITE_CAPTCHA_ENABLED=true` and
real `VITE_TURNSTILE_SITE_KEY` (both pre-existing, not added by this
etapa), pointed at `moneiro-dev`, and the repo owner signed in, opened
Settings → Delete account, re-entered the password, typed `DELETE`, and
solved the real Turnstile widget directly inside `DeleteAccountDialog`.
**This process never observed, logged, requested, or stored the CAPTCHA
token, the password, or the resulting session JWT at any point** — the
real `reauthenticate()`/`deleteAccount()` code path consumed the token
automatically, exactly as it does for any real user; verification was
done entirely afterward and entirely read-only, via service_role queries
against the database and edge-function logs.

### Real QA deletion — full verification, read-only, after the fact

A synthetic QA account (`qa-deletion-manual-<timestamp>@moneiro-dev-qa.test`,
service_role-created, Free plan, single owner household, one fictitious
cash account — no billing history at all) was, after the repo owner's own
real submission:

- **Gone**: the household, the profile, the `household_members` row, the
  one account, the `account_deletion_operations` marker (cascade-deleted
  automatically on `auth.admin.deleteUser()`, never an explicit cleanup
  step — proving 5S.11c's own marker-lifecycle design works for real, not
  just in a local fixture), `auth.users`, and `auth.sessions` for that
  user — all independently confirmed absent.
- **Correctly nothing tombstoned**: zero `account_deletion_tombstones`
  rows exist for this account — correct, since a Free account with no
  Lemon Squeezy customer/subscription history has nothing to tombstone.
  The "only a PII-free HMAC may remain" requirement is met by there being
  nothing to hash in the first place, not by an untested code path.
- **QA Monthly and QA Annual — the two pre-existing real households this
  repo owner already uses for billing QA — are byte-identical** to a
  baseline captured before any migration/deploy/test in this etapa: same
  ids, same `updated_at`, same member/account counts, same subscription
  and billing-customer `updated_at`. Checked three times (before the
  migrations, after the deploys, after the real deletion) — identical
  every time.
- **Billing/webhook counts unchanged**: `subscriptions`,
  `billing_customers`, `billing_checkout_intents` (2 each),
  `subscription_webhook_events` (16) — identical before and after. Zero
  webhook resend.
- **`households`/`auth.users` totals both returned to exactly 2** — the
  same two pre-existing accounts, nothing more, nothing less.
- **Edge-function logs contain zero PII**: `get_logs('edge-function')`
  shows only method/status/URL/execution-time for every call in this
  etapa's window (`account-deletion-status POST 200`, `delete-account
  POST 200`, plus this etapa's own earlier unauthenticated probes) —
  never a raw body, token, or email.

### Cleanup

The local dev server was stopped; every temp file that ever held the
tombstone secret or a remote API key (anon/service_role, fetched via
`supabase projects api-keys --reveal` specifically to script the
service_role-side setup/verification steps, since the account-deletion
flow itself needs no service_role access from the browser at all) was
deleted immediately after use — confirmed via `git status` showing
nothing tracked or untracked beyond the pre-existing `.claude/`.

### Zero remote/deploy beyond this etapa's own authorized scope

No production project exists or was touched (none is linked to this
repo). No Lemon Squeezy contact. No `db push`/migration beyond the two
authorized ones. No frontend/DNS deploy. No `git push`.

### Confidentiality

No secret value (tombstone secret, service_role/anon/publishable keys,
QA password, CAPTCHA token, session JWT) appears anywhere in the changed
files, command history, or this entry — every one was generated into or
read from a temp file, used, and deleted, never printed. The QA account's
email is a clearly-labeled, `.test`-TLD, single-use synthetic fixture
(deleted by the test itself), never a real address.

## 5S.12a — PWA installability: secure architecture defined — AUDITED, NOT YET IMPLEMENTED

**Status: audit and architecture only. No service worker, manifest, or
caching code exists yet — nothing here is a runtime control, and this
entry does not claim one. Do not read this as "PWA security: done."**

### Why this needed its own audit before any code

Moneiro processes financial data through Supabase Auth/REST/RPC/Edge
Functions and redirects to Lemon Squeezy for payment. A service worker
is a same-origin, long-lived network intermediary that can — if
misconfigured — cache an authenticated response, leak data across users
on a shared device, or let a stale bundle keep talking to a changed
backend. Etapa 9A audited the full request surface (every real network
origin this app calls), built a 20-item threat model, and defined a
binding contract before any of that code is written.

### What the audit found

Zero pre-existing PWA infrastructure of any kind (confirmed by a
repo-wide search for `serviceWorker`, `manifest`, `workbox`,
`CacheStorage`, `IndexedDB`, and related APIs — none present). Full
inventory, request/cache matrix, threat model, technology decision
(`vite-plugin-pwa` in `generateSW` mode, evidence-based, § 4 of the doc
below), and the exact manifest/caching/offline/update/install contract:
`docs/pwa-architecture.md`.

### The binding policy this etapa commits Etapa 9B/9C to

- Every `*.supabase.co` request (Auth/REST/RPC/Edge Functions) stays
  network-only — no caching rule targets that origin, ever, not even a
  narrow one.
- POST requests are never intercepted for caching (the Cache API itself
  rejects `cache.put()` for non-GET requests, spec-enforced — this
  policy is a second, explicit layer on top of that platform guarantee,
  not a substitute for auditing it).
- The account-export ZIP, HIBP, Turnstile, and Lemon Squeezy responses
  are all explicitly on the never-cache list.
- No offline mechanism may queue or replay a financial mutation; zero
  Background Sync for data operations; zero Push Notifications this
  etapa.
- An old service worker is never silently kept in control after a
  deploy, and an update is never auto-applied mid-session — detect,
  notify, user-driven reload only.

### What closes this

Etapa 9B (manifest/icons/service worker/safe caching) and Etapa 9C
(install/update/offline UX + Playwright) — each gets its own entry here
once real, tested runtime controls exist. This entry stays
`AUDITED, NOT YET IMPLEMENTED` until then; it must not be edited to say
`CLOSED` before a real service worker with a real, tested never-cache
guarantee actually ships.

## 5S.12b — PWA installability foundation activated: real service worker, real never-cache proof — CLOSED, BUILD ARTIFACT ONLY (never deployed)

**Status: a real, generated service worker now exists and its never-cache
guarantee is empirically proven — against the actual built artifact
(`dist/sw.js`) and against a real running `vite preview` instance, not
just the source config that produced it. This closes Etapa 9B's own
scope. It does not close Etapa 9 as a whole — 9C's install/update/
offline UX and its Playwright suite are still open, and this build has
never been deployed to `moneiro-dev` or any production origin.**

### What shipped

`vite-plugin-pwa@1.3.0` (exact-pinned, pulling Workbox `7.4.1`) in
`generateSW` mode, `registerType: 'prompt'`, `injectRegister: null` (this
project registers the service worker itself via
`src/features/pwa/registerServiceWorker.ts`, using the plugin's
`virtual:pwa-register` module — exactly one registration path, never the
plugin's own auto-injected `<script>`). Full manifest per
`docs/pwa-architecture.md` § 5.1, six new PNG icons (Apple touch icon,
two regular + two maskable sizes) rasterized from the existing
`favicon.svg` brand mark via `scripts/pwa-icons/generate-icons.mjs`
(Playwright's own already-installed Chromium — no new graphics
dependency), and `public/_headers` additions giving `sw.js`/the Workbox
runtime chunk/`manifest.webmanifest`/`index.html` a revalidating
`Cache-Control: no-cache` and content-hashed `dist/assets/*` a
year-long immutable cache, without touching the pre-existing CSP or any
other security header.

### The never-cache guarantee — proven, not assumed

`src/features/pwa/pwaBuild.test.ts` reads a real `npm run build` output
and asserts, against `dist/sw.js` itself:

- `supabase`, `pwnedpasswords`, `challenges.cloudflare`, and
  `lemonsqueezy`/`lemon-squeezy`/`pay.moneiro` never appear anywhere in
  the built service worker — no cache rule can exist for an origin that
  is never mentioned.
- Exactly 2 runtime-caching routes exist (the two static Tesseract CDN
  allowlist entries — `docs/pwa-architecture.md` § 5.3), each
  origin-checked (never a bare/cross-origin wildcard) and explicitly
  `GET`-only.
- `skipWaiting()` is never called unconditionally — only inside a
  `message` handler gated on an explicit `SKIP_WAITING` message; a new
  service worker installs and waits, it never seizes control of
  already-open tabs on its own (`clientsClaim()` is never called at
  all — a direct consequence of `registerType: 'prompt'`).
- The precache manifest contains 86 entries, every one a real file in
  `dist/`, matching an allowed static-asset shape only (`index.html`,
  `manifest.webmanifest`, `favicon.svg`, `apple-touch-icon.png`, the 4
  manifest icons, `assets/*.{js,css}`) — nothing under `src/`, no test/
  report/export/QA artifact, no secret-shaped string anywhere in `dist/`.

This was re-verified live during this etapa's own recovery, against a
real running `vite preview` (port 4173) with Playwright's own Chromium
(ad-hoc verification script, not committed — see "Testing without Claude
Browser" below): the service worker registers and reaches `activated`,
`caches.keys()`/`cache.keys()` enumeration shows only same-origin
precache entries (zero Supabase/HIBP/Turnstile/Lemon Squeezy URLs in any
cache), and an unauthenticated visit to `/app/today` correctly redirects
to `/auth/sign-in` (`ProtectedRoute` unaffected by the service worker).

### Why the lockfile diff is large

`package-lock.json` grew by several thousand lines from a single new
`devDependency`. `vite-plugin-pwa` pulls in `workbox-build` (which
itself vendors a Rollup-based bundler — `@trickfilm400/rollup-plugin-off-
main-thread`, `ejs`, `jake`, etc. — to assemble the generated service
worker) as a transitive tree; this is normal for this class of build
tool, not a sign of an oversized or suspicious dependency addition. `npm
audit` confirms no high/critical vulnerability was introduced by this
addition specifically — see below.

### Dependency security: no new high/critical introduced

`npm audit` on the resulting tree reports 1 moderate + 3 high findings
(`brace-expansion`, `postcss`, `react-router`/`react-router-dom`), all
pre-existing:

- `react-router-dom` and `postcss` are pre-existing direct dependencies,
  untouched by this etapa.
- `brace-expansion` resolves to three different versions in the tree.
  The audit's own vulnerable ranges are `<=1.1.17` and `4.0.0–5.0.8`.
  The copy `vite-plugin-pwa` → `workbox-build` →
  `@trickfilm400/rollup-plugin-off-main-thread` → `ejs` → `jake` →
  `filelist` → `minimatch` pulls in resolves to `2.1.4` — outside both
  vulnerable ranges, and correspondingly absent from the audit's own
  affected-`nodes` list (only the pre-existing `eslint`/
  `typescript-eslint` paths, at `1.1.16` and `5.0.7`, are flagged).

No `PWA DEPENDENCY SECURITY BLOCKED` condition applies.

### Testing without Claude Browser

This etapa's own recovery (after an interrupted session) was completed
under an explicit constraint: no Claude Browser tool use. Verification
instead used `npm test` (`pwaBuild.test.ts`'s own real-build structural
assertions against `dist/sw.js`, above), `npm run build` inspected
directly, and a temporary, uncommitted Playwright script driving
Playwright's own bundled Chromium against the already-running `vite
preview` server (its PID independently confirmed to belong to this
repository before being reused) — `caches.keys()`/CDP-equivalent Cache
Storage enumeration via `page.evaluate`, service-worker registration
state, and the `/app/today` redirect check. The script was deleted after
use; it was never part of the committed test suite (Etapa 9C's own
`e2e/pwa.spec.ts`, per `docs/pwa-architecture.md` § 6/§ 7, is the
permanent home for this class of test). No orphaned browser or preview
process remained afterward.

### What remains — Etapa 9C, not this entry

The install prompt (Android/desktop `beforeinstallprompt`), the manual
iOS "Add to Home Screen" instructions, the update-notify UI consuming
`subscribePwaRegistration`/`applyPwaUpdate`, the offline-fallback UI, and
the full Playwright suite from `docs/pwa-architecture.md` § 6 (update
flow, offline fallback, install prompt, standalone-mode detection,
logout/cross-account cache isolation) are all still open. This entry
does not claim any of that is done.

### What closes Etapa 9 as a whole

Etapa 9C. Until then, Etapa 9's own roadmap entry
(`docs/launch-roadmap.md`) stays open, and this service worker has never
been deployed to `moneiro-dev` or any production origin — zero remote/
deploy contact was made to produce or verify this entry.

## 5S.13 — PWA install/update/offline UX and E2E — CLOSED LOCALLY, DEVICE INSTALL VERIFICATION PENDING

**Status: install/update/offline UX implemented and tested (unit,
component, and real-browser E2E via Playwright CLI — no Claude Browser
tool used). This closes Etapa 9C, and with it Etapa 9 as a whole,
*locally*. It does not claim the real native install dialog (Android/
Chromium `beforeinstallprompt`, iOS "Add to Home Screen") has been
verified on a real device — that step is explicitly still open, and this
entry's own verdict says so.**

### What shipped

- **Install** (`src/features/pwa/installController.ts` +
  `InstallAppButton.tsx`/`InstallAppSection.tsx`): the captured
  `beforeinstallprompt` event lives only in memory (never `localStorage`/
  `sessionStorage`), the native prompt fires only on a real click,
  concurrent/duplicate prompts are guarded, and the CTA renders nothing
  at all once already installed or where installation isn't a real
  option. iOS gets manual "Share → Add to Home Screen" instructions in
  the existing `Modal` (focus trap/`Escape`/`aria-modal` inherited, not
  reimplemented) — never a claim that a native dialog can be forced.
- **Update** (`UpdateBanner.tsx`): `needRefresh` from 9B's own
  `registerServiceWorker.ts` drives a banner; the reload is applied
  exactly once, only after an explicit "Update now" click, with a real
  failure surfaced as a real (retryable) error rather than a false
  success. "Later" dismisses without ever applying anything.
  `skipWaiting` remains message-gated exactly as 9B built it — unchanged.
- **Offline** (`OfflineBanner.tsx`/`useOnlineStatus.ts`): reacts only to
  the browser's own `online`/`offline` events — no polling, and
  structurally unable to relabel an auth/server error as "offline" (it
  never observes a request's outcome). No financial data is ever shown
  from any offline cache — there is none to show (9B's own network-only
  policy for every Supabase request means nothing was ever cached to
  begin with; this etapa's offline banner reports connectivity, it does
  not invent a data source).

### A real bug found and fixed here, in 9B's own code

`registerServiceWorker.ts`'s `notify()` passed the same mutated `state`
object reference to every subscriber. A React `useState`-based consumer
(exactly what `UpdateBanner` is) bails out of re-rendering on that
reference via `Object.is` — the update banner would never have appeared
even when a real update was waiting, a real functional gap that 9B's own
plain-callback tests could not have caught (they never rendered a real
component against it). Fixed by snapshotting a new object on every
`notify()`, in both `registerServiceWorker.ts` and the new
`installController.ts`. Covered by a real-component-render regression
test, not just a callback-was-called assertion.

### Test coverage

Unit (`installController.test.ts`, 20 tests) + real-component
(`InstallAppButton`/`InstallAppSection`/`UpdateBanner`/`OfflineBanner`,
`@testing-library/react`, ~26 tests) + `e2e/pwa.spec.ts` (10 tests × 6
viewport projects = 60), run via Playwright CLI against a real
`npm run build && npm run preview`, never Claude Browser. Full detail:
`docs/pwa-architecture.md` § 11.

### Cache Storage matrix — proven live, not just statically

Against the real running preview, after real navigation (including an
unauthenticated `/app/today` → `/auth/sign-in` redirect and an offline/
online cycle):

| Check | Result |
|---|---|
| Any Supabase/HIBP/Turnstile/Lemon Squeezy URL cached | Zero |
| Any non-`GET` request cached | Zero |
| Any cached request carrying an `Authorization` header | Zero |
| Runtime (non-precache) cache contents | Only the approved Tesseract CDN origins (empty in this run — OCR was never invoked) |
| Precache size | 86 entries, unchanged from 9B |

### What could not be automated — local verification vs. real device

- Real native install dialogs (Chromium's `beforeinstallprompt`
  installability heuristics; iOS's actual "Add to Home Screen" Share
  sheet) cannot be forced from any test harness. The UX *logic* around
  them (when the CTA shows/hides, what happens on each outcome) is fully
  unit/component-tested; the native dialog itself needs a human on a
  real device.
- The full update flow (`needRefresh` → click → single reload) needs two
  distinct deployed builds; not exercised end-to-end here (documented,
  not silently skipped) — the banner's own logic is fully covered
  against a mocked registration.

### npm audit

Same 4 pre-existing flagged packages as 5S.12b (`brace-expansion`,
`postcss`, `react-router`, `react-router-dom`) — unchanged, since this
etapa adds **zero** new dependencies (`npm install` was never run).
Precise advisory-vs-package-vs-instance terminology reconciled in
§ 5S.16.

### Zero remote/deploy/push

No Supabase remote contact, no Lemon Squeezy contact, no deploy, no DNS,
no `git push`. `.claude/` was never read, modified, or staged.

### Verdict

**ETAPA 9 — COMPLETE LOCALLY, DEVICE INSTALL VERIFICATION PENDING.**

## 5S.14 — Secure CI/CD architecture defined — AUDITED, NOT YET IMPLEMENTED

**Status: audit and architecture only. No `.github/workflows/` file
exists yet — nothing here is a runtime control, and this entry does not
claim CI is implemented. Do not read this as "CI: done."**

### Why this needed its own audit before any workflow file

A CI pipeline is a new, automatic execution surface for this repo's own
code, on infrastructure this project doesn't control end-to-end — a
misconfigured workflow can leak a secret to a fork PR, run with
over-broad `GITHUB_TOKEN` permissions, poison a shared cache, or (worst
case for this specific app) accidentally reach the real `moneiro-dev`
Supabase project or Lemon Squeezy. Etapa 10A audited every existing npm
script, Vitest/Playwright config, and Docker/browser/secret/remote
dependency, built a 19-item threat model, and defined a binding job
architecture before any workflow YAML is written.

### What the audit found

Zero pre-existing CI (`.github/` does not exist anywhere in this repo).
**No `git remote` is configured from this environment** — the actual
GitHub hosting tier (public/private), Actions cost profile, and any
branch-protection state cannot be confirmed here; this is the single
most material open decision for 10B, not something this audit invents
an answer to. The default `npm test` suite (170 files / 1853 tests) is
fully offline/mocked, needs zero Docker/browser/secret — confirmed by
every `vitest.security*.config.ts`'s own doc comment, each written
specifically to keep its suite OUT of that default run.
`npm run build`/`lint`/`typecheck` all already succeed with placeholder,
non-real `VITE_SUPABASE_*` values (proven directly by
`playwright.config.ts`'s own `webServer.env`, used successfully
throughout Etapa 9B/9C). **Exactly one script anywhere in this
repository can reach a real remote origin**:
`test:security:captcha-remote-boundary` — real Cloudflare Turnstile,
real `moneiro-dev` — and it structurally refuses to run without both a
populated `.env.local` pointing at that real project and an explicit
`ALLOW_MONEIRO_DEV_REMOTE_CAPTCHA_TEST=true` opt-in (a `throw` before
any request otherwise, verified directly in
`security-tests-remote/captchaRemoteBoundary.test.ts`). This script must
never be referenced in any CI workflow, ever. Full inventory, threat
model, and job architecture: `docs/ci-architecture.md`.

### The binding policy this etapa commits Etapa 10B to

- `test:security:captcha-remote-boundary` is referenced in **zero**
  workflow files, permanently — the one real remote-Supabase/real-Cloudflare
  risk in this repo's entire test surface is excluded by design, not by
  a runtime flag someone has to remember to set correctly.
- Every workflow gets an explicit `permissions: contents: read` — no
  broader `GITHUB_TOKEN` scope anywhere.
- Every third-party GitHub Action is pinned to a full commit SHA, never
  a mutable tag.
- `npm ci` only — never `npm install`/`update`/`audit fix` in any
  workflow.
- No deploy step, no Supabase migration/Edge Function push, no DNS/hosting
  action exists in any recommended job — Etapa 12's own separate,
  explicitly-gated scope.
- No `.github/dependabot.yml` with auto-merge — a deliberate, separately
  human-approved decision if ever wanted, never a default this document
  sets.

### What closes this

Etapa 10B (workflow implementation), once the GitHub-hosting decision
(`docs/ci-architecture.md` § 6) is answered. This entry stays
`AUDITED, NOT YET IMPLEMENTED` until then; it must not be edited to say
`CLOSED` before a real, running `.github/workflows/` file exists and has
actually gated a real PR.

## 5S.15 — Secure CI/CD workflows implemented — CLOSED LOCALLY, GITHUB VERIFICATION PENDING

**Status: `.github/workflows/ci.yml`, `e2e.yml`, and `supabase-local.yml`
now exist and every command in them has been run and passed LOCALLY —
this repository has never been pushed to GitHub (no remote is even
configured), so no real GitHub Actions run has ever executed any of
this. Do not read this as "CI: verified on GitHub" — it is not, and
`docs/ci-architecture.md` § 8 states the exact line between what was and
wasn't verified.**

### Approved decisions (human, prior to this etapa)

1. The GitHub repository will be private.
2. Playwright (`e2e.yml`) runs on every PR and on push to `master`.
3. `supabase-local.yml` is implemented now, but `workflow_dispatch` only
   — no automatic trigger until a first real GitHub run is watched.

### What shipped

Three workflows exactly matching § 5S.14's own architecture, each with
`permissions: contents: read` (nothing broader, anywhere), a
`concurrency` group with `cancel-in-progress: true`, an explicit
`timeout-minutes`, and every third-party action pinned to a full,
independently-verified 40-character commit SHA (`actions/checkout`,
`actions/setup-node`, `actions/cache`, `actions/upload-artifact` — each
confirmed via a public, unauthenticated `git ls-remote`/`git fetch`
against the official repository, never typed from memory; full detail
`docs/ci-architecture.md` § 8). `test:security:captcha-remote-boundary`
is referenced in **zero** workflow files — the one real-remote-capable
script in this repository's entire test surface stays permanently
excluded, proven by a dedicated structural test, not just a stated
intent.

### A real classification error, corrected

`docs/ci-architecture.md`'s own 10A table had mis-marked
`test:e2e:dev-auth` as Docker-free. Reading its real orchestrator script
while deciding `e2e.yml`'s contents showed it genuinely starts/patches a
real local Supabase stack — corrected in place, and the script excluded
from every 10B workflow (alongside the two already-known Docker+browser
combo scripts) rather than silently misplaced into either job.

### The npm audit baseline mechanism

`scripts/security/checkNpmAuditBaseline.mjs` (+ `auditBaselineDiff.mjs`,
pure diff logic, unit-tested with synthetic fixtures — never a real
`npm audit` call in a test) gates on a checked-in baseline
(`scripts/security/npm-audit-baseline.json`) identified by
`(package, advisory-source-id)` pairs — stable enough to survive a
package having multiple distinct advisories. Fails ONLY on a genuinely
new finding or an existing one escalating in severity; a resolved
finding disappearing is reported but never fails a build. Wired into
`ci.yml` as `npm run test:security:audit-baseline` — never
`npm audit fix` anywhere.

### Structural self-verification

`scripts/ci/workflowSecurity.test.ts` (81 tests, part of
`npm run test:scripts`) statically re-verifies every invariant above
against the literal committed workflow YAML — SHA pinning, minimal
permissions, `persist-credentials: false`, zero `secrets.*`, zero
forbidden remote/deploy command, the CAPTCHA-remote exclusion,
`supabase-local.yml`'s `workflow_dispatch`-only trigger, timeout/
concurrency presence, artifact failure-only/retention/path-allowlist
hygiene, zero dependency-mutating npm command, and that every
`npm run <script>` referenced actually exists in `package.json`. A
future edit that accidentally regresses any of this fails locally
before it can ever reach a real PR — also wired into `ci.yml` itself
(`npm run test:scripts`) for ongoing enforcement on every future PR.

### A real Windows-specific incident during this etapa's own validation

An early draft of the structural test above hung for over a minute — a
genuine ReDoS (nested-quantifier regex catastrophically backtracking
against real multi-hundred-line file content), fixed by switching to a
literal fixed-marker string split. The stuck process, once killed via
the harness's own `TaskStop`, turned out to still be alive underneath —
only the shell wrapper had been reaped, not the real `vitest`/Node
process tree — which then held a Windows file lock that made a
subsequent real `npm ci` fail mid-reinstall and briefly leave
`node_modules` broken (`vite` itself unresolvable). Diagnosed via a real
process-tree inspection (confirming the orphan was genuinely this
repo's own, not something unrelated), terminated with a tree-wide kill,
and `npm ci` re-run to a clean, verified success. Full account:
`docs/ci-architecture.md` § 8 — kept in full because understating a real
incident would be worse than not having hit one.

### Real local validation results

Job A: `npm ci`, `git diff --check`, lint, typecheck, `npm test` (1853
tests), build, audit-baseline, `test:scripts` (94 tests) — all green.
Job B (Playwright CLI, no Claude Browser): main suite 619 passed / 5
skipped (env-gated by design), CAPTCHA-stub suite 28/28 — zero orphaned
processes/ports afterward. Job C: run against an **already-running**
local Supabase stack this session did not start (found already up) and
therefore deliberately did not stop either (stopping state this session
didn't create would be outside this action's own scope) — pgTAP 468/468
assertions, and all 9 `test:security:*` scripts (86 tests total) passed,
totaling ~18 minutes of real wall-clock execution
(`delete-account-edge-local` alone: ~9.4 minutes — a real, thorough
multi-scenario suite, not a fluke). This measurement directly falsified
the original `timeout-minutes: 30` estimate; fixed to 45 in the
committed file. Neither the real `supabase start` cold-boot nor
`supabase stop` teardown were exercised this session, and — stated
plainly — **none of this ran on Linux, and none of this ran as a real
GitHub Actions job.**

### npm audit

Unchanged — same 6 (package, npm-source-id) vulnerability-instance
entries (4 distinct real advisories — § 5S.16), same baseline, zero new
dependency installed this etapa.

### What remains before real GitHub verification

The GitHub repository must exist (private, per the approved decision), a
real `git push` must happen, and a first real run of each workflow must
be watched — `ci.yml`/`e2e.yml` automatically on the first real PR/push,
`supabase-local.yml` manually, with its timing re-measured against a
real cold `ubuntu-latest` runner before any decision about giving it an
automatic trigger. None of these four steps happened this etapa.

### Zero remote/deploy/push

No GitHub repository created, no remote added, no authenticated GitHub
API call, no `git push`, no branch protection touched. No Supabase
remote contact (`--linked` never used, no project ref, no `db push`, no
`functions deploy`, no `migration repair`, no `secrets set` — proven by
the structural test suite, not just stated). No Lemon Squeezy contact,
no deploy, no DNS. Zero dependency installed/updated/removed. `.claude/`
was never read, modified, or staged.

### Verdict

**ETAPA 10B — COMPLETE LOCALLY, READY FOR PRIVATE GITHUB CI ACTIVATION.**

## 5S.16 — Locale-fallback hardening and npm audit terminology reconciliation — CLOSED LOCALLY, GITHUB VERIFICATION PENDING

**Status: a reported bug (a `ru-RU` browser allegedly showing raw i18n
keys on the sign-in page) was investigated exhaustively and could NOT be
reproduced against current source — documented honestly below, not
glossed over. One real, narrow gap was found and hardened as
defense-in-depth regardless (with a real near-miss caught and fixed
before it could ship as its own regression). Separately, `npm audit`'s
own "4 vs 6" terminology across `docs/ci-architecture.md`/this file was
reconciled to the precise underlying counts.**

### The reported bug — investigated, not reproduced

A screenshot reportedly showed the sign-in page rendering raw i18n keys
(e.g. `signIn.title`) for a `ru-RU` browser, with Turnstile itself
rendering in Russian — a signal the OS/browser locale genuinely was
`ru-RU`. Exhaustive reproduction was attempted against the real app i18n
singleton (`src/i18n/index.ts`, freshly re-initialized per scenario) and,
separately, in a real browser via Playwright CLI — every required
scenario (`ru-RU`, `fr-FR`, multi- and single-entry
`navigator.languages`, a missing/invalid/stale `moneiro.language`
localStorage cache, `ro-RO`, `en-US`, region variants like `ro-MD`,
pseudo-locales) resolved correctly, with real translated output, never a
raw key. **The current source, as it exists in this repository, does not
exhibit the reported bug.** Two honest, non-speculative caveats: (1) a
stale service worker serving an older, already-superseded build (Etapa
9B/9C, `registerType: 'prompt'`, never auto-updating) remains a
structurally plausible explanation for a discrepancy between an observed
screenshot and current source behavior — this was not independently
provable from this environment; (2) one real, confirmed jsdom-vs-real-
browser discrepancy was found (below) — unrelated to raw keys, but proof
that jsdom alone cannot be trusted for every edge case in this area.

### A real, confirmed jsdom-vs-real-browser discrepancy (not a raw-keys bug)

When `navigator.languages` contains ZERO candidates matching any
supported language (not even after language-only reduction — e.g.
`['ru-RU', 'ru']` with no English anywhere), jsdom's own detector
polyfill resolves to `en` (`FALLBACK_LANGUAGE`), while real Chromium
resolves the identical scenario to `ro` (`DEFAULT_LANGUAGE`, the first
entry in `supportedLngs`) instead. Both are real, fully-translated,
deterministic outcomes — never raw keys — so this is not itself a bug,
but it is real evidence that this one edge case cannot be trusted from
jsdom alone; `e2e/i18n-locale-fallback.spec.ts` is the authoritative
check for it, accepting either resolved language explicitly, with the
discrepancy documented in both the unit and e2e test files' own comments
so a future reader isn't left to rediscover it.

### The one real gap, hardened — and a near-miss caught before shipping

`src/i18n/index.ts`'s pre-existing post-init guard only handled an
EMPTY `i18n.language` (`if (!i18n.language) ...`), never a
truthy-but-unsupported one. Widened to also correct any resolved
language whose language-only part isn't in `RUNTIME_LANGUAGES` — pure
defense-in-depth against a future config regression, not a fix for a
reproduced failure. **A real near-miss while building it**: an early
version compared `i18n.language` against `RUNTIME_LANGUAGES` with an
EXACT match. With a single-entry `navigator.languages` (e.g. just
`['en-US']`), i18next can legitimately leave `i18n.language` as the full
region-qualified tag rather than reducing it — the exact-match guard
then incorrectly "corrected" this perfectly valid, correctly-translating
resolution down to the default language, which would have been a real,
shipped regression for exactly the class of users (region-specific
English/Romanian locales) this hardening was meant to protect. Caught by
testing before commit, fixed to check the language-only part instead
(matching the same reduction `load: 'languageOnly'` already applies to
resource loading) — `src/i18n/localeFallback.test.ts`'s own dedicated
test exists specifically so this exact regression can never come back
silently.

### Test coverage

`src/i18n/localeFallback.test.ts` (14 tests, real app i18n singleton,
`vi.resetModules()` per scenario) and `e2e/i18n-locale-fallback.spec.ts`
(6 tests × 6 viewport projects = 36, real browser via Playwright CLI, no
Claude Browser) — both asserting on translated OUTPUT (never a raw
`ns:key`/`key.path` fragment) rather than the exact literal
`i18n.language` string, which this etapa's own investigation showed is
not stable enough across environments to assert on directly.

### npm audit — terminology reconciled, not re-triaged

No new dependency installed; the underlying findings are unchanged from
5S.15. What changed is precision: `npm audit`'s own metadata reports
**4 packages flagged** (`brace-expansion`, `postcss`, `react-router`,
`react-router-dom` — the last inherits its flag from depending on
`react-router`, contributing no advisory of its own). Those map to
exactly **4 distinct real advisories** (GHSA-mh99-v99m-4gvg,
GHSA-rgw5-rvv9-x895, GHSA-fxqj-rqcc-2cmp, GHSA-qwww-vcr4-c8h2 — the last
already has its own dedicated re-evaluation entry,
`docs/launch-roadmap.md`'s Etapa 11 scope). `npm`'s own JSON additionally
splits the first two advisories into **6 npm-internal `(package,
source)` records** — one per affected semver range, not per advisory —
which is the granularity `scripts/security/npm-audit-baseline.json`
tracks (deliberately finer than "4 advisories," never coarser: a new
range split on an already-known advisory is still caught as a real
change). `scripts/security/auditBaselineDiff.mjs` gained
`countDistinctAdvisories` (reporting-only, never the diff's own key) and
4 new tests proving this exact distinction with a synthetic fixture
mirroring this project's own real shape. The CLI
(`checkNpmAuditBaseline.mjs`) now prints both numbers. Confirmed: this
was Scenario A (4 real advisories, no unapproved additions) — the
baseline file itself required zero content change, only clearer
labeling.

### Validation

`git diff --check` clean; `npm run lint`/`npm run typecheck` clean;
`npm test` — 1867 tests (171 files, +14 for the new locale-fallback
suite), all green; `npm run build` — 86 precache entries, unchanged;
`npm run test:scripts` — 98 tests (+4 for the advisory-distinction
tests), all green; `npm run test:security:audit-baseline` — 6 findings
(4 distinct real advisories), all already baselined, none escalated;
`e2e/i18n-locale-fallback.spec.ts` — 36/36 across all 6 viewport
projects, zero orphaned processes/ports afterward.

### Zero remote/deploy/push

No GitHub repository created, no remote added, no push. No Supabase
remote contact. No Lemon Squeezy contact, no deploy, no DNS. Zero
dependency installed/updated/removed; `package-lock.json` untouched.
`npm audit fix` never run. `.claude/` was never read, modified, or
staged.

### Verdict

**ETAPA 10B.1 — COMPLETE, READY FOR PRIVATE GITHUB CI ACTIVATION.**

## 5S.17 — Real GitHub Supabase-local run, the `dbQueryLocal` output-contract fix, and CLI version pinning — ONE RUN DONE, SECOND PENDING APPROVAL

**Status: the first-ever real, manually-dispatched `supabase-local.yml`
run on GitHub Actions (`ubuntu-latest`) failed — a real, confirmed CLI
output-parsing defect in a test helper, not a security incident and not
a secret leak. Root-caused byte-exact, fixed, and re-validated locally
across all 8 consumer suites. The fix is not yet confirmed on a real
GitHub runner; that requires a second dispatch, explicitly withheld
pending separate user approval.**

### The failure, and why it is not a security finding

`security-tests-fx/localSupabase.ts`'s `dbQueryLocal()` shells out to
`supabase db query --local --output-format json` to run trusted,
hardcoded SQL fixtures (never user input) against the local-only test
database — the same `--local`-only, never-remote design already
documented throughout this file. The failure was a parsing bug in how
the helper interpreted the CLI's own stdout, not an exposure of any
credential, connection string, or query result: the fixed helper's
error path (`DbQueryOutputError`, `security-tests-fx/localSupabase.ts`)
was audited and tested explicitly to never surface the SQL text, raw
stdout/stderr, or the temp file path in any thrown message — only a
structural category (e.g. "not a JSON array") or a numeric exit code.

### Root cause: `--agent auto` is environment-dependent, confirmed both ways

The Supabase CLI's `--agent {auto,yes,no}` flag (default `auto`)
resolves differently depending on whether AI-agent environment markers
are present in the invoking shell — confirmed empirically (stripping
those markers locally reproduces the real CI crash's exact byte
position) and independently upstream (supabase/cli#5762, a third party
hitting the identical mechanism on `ubuntu-latest`). Under one
resolution, `--output-format json` wraps results in an object; under
the other, it emits a bare array — and the old parser assumed only the
former. The fix passes `--agent no` explicitly, closing the
environment-dependence entirely rather than working around one
resolution of it.

### CLI version pinning — closing a real supply-chain drift gap

The Supabase CLI was, until this etapa, entirely unpinned:
`package.json`/`package-lock.json` never declared it, so every `npx
supabase` invocation — on any developer machine and on every CI run,
independently — silently resolved whatever the npm registry considered
"latest" at that exact moment. `supabase@2.111.0` (the version this
etapa's diagnosis and fix were validated against) is now an exact
`devDependency`. This is the same class of hardening this file already
applies elsewhere (SHA-pinned GitHub Actions, `npm ci`-only dependency
installation): a tool whose behavior can silently change between two
otherwise-identical runs is a standing risk to this project's own
test-integrity guarantees, independent of any single bug it happened to
expose this time.

### Validation

All 8 `dbQueryLocal`-consuming suites re-run against a real local stack
after the fix, all green: `test:security:fx-edge-local` (5/5 — the exact
suite that crashed on GitHub), `fx-concurrency` (3/3), `fx-mock-gate`
(10/10), `webhook-edge-local` (13/13), `checkout-portal-edge-local`
(19/19), `export-edge-local` (4/4, including a real 1,501-row export),
`delete-account-edge-local` (13/13, the heaviest suite), and
`billing-concurrency` (1/1) — 68 tests total, plus 42 new unit/contract/
real-CLI tests for the parser and arg-builder itself
(`security-tests-fx/localSupabase.test.ts`). `npm test` (1869/1869),
`npm run test:scripts` (112/112), `npm run lint`, `npm run typecheck`,
and `npm run build` all pass unchanged. `npm audit`: identical 4
pre-existing flagged packages, zero new advisory from the pinned CLI or
its transitive dependencies (confirmed both before and after
installation) — `scripts/security/npm-audit-baseline.json` untouched.

### What is, and is not, proven

The one real GitHub run (Etapa 10C.3, run id `31160180908`) proves the
*old* code fails for real on `ubuntu-latest` — not a hypothetical, not a
Windows-only concern. It does **not** prove the fix above works on that
same real runner: all of this etapa's own validation, however thorough,
ran on Windows + Docker Desktop. `--agent no` is explicit specifically
so the runner's own shell environment shouldn't matter, and stripping
AI-agent markers locally reproduces byte-identical CLI output either
way — but the actual Linux CLI binary was never itself exercised this
etapa. **A second real `supabase-local.yml` dispatch is required to
confirm this on GitHub, and is explicitly not requested here — it
remains pending separate, explicit user approval**, per this project's
own standing rule against declaring a workflow green before a real run
proves it.

### Zero remote/deploy/push (this fix's own validation work)

No Supabase remote contact, no `--linked`, no `db push`/`migration
repair`/`functions deploy`/`secrets set`. No Lemon Squeezy contact, no
deploy, no DNS change. No second `supabase-local.yml` dispatch. Only
`security-tests-fx/localSupabase.ts`, its new test file, `package.json`/
`package-lock.json` (the CLI pin), and this documentation were touched.
`.claude/` was never read, modified, or staged.

### Verdict

**ETAPA 10C.4b — dbQueryLocal output-contract fix and Supabase CLI
version pin COMPLETE AND VALIDATED LOCALLY; GitHub confirmation PENDING
a separately-approved second dispatch.**

## 5S.18 — Second real GitHub Supabase-local run, the `Connection: close` keep-alive fix, and a second (unrelated) audit drift — FIX COMPLETE AND VALIDATED, GITHUB CONFIRMATION PENDING

**Status: the second real, manually-dispatched `supabase-local.yml` run
(Etapa 10C.5, run id `31188150356`) confirmed 5S.17's `dbQueryLocal` fix
completely — including the exact suite that crashed the first time —
then failed on a second, unrelated, real bug: an intermittent HTTP
keep-alive race against the local Edge Runtime. Root-caused via direct
local reproduction (Etapa 10C.6a) and fixed (Etapa 10C.6b) with a single,
narrow header change, confined entirely to the local test harness.**

### The bug, and why it is not a security finding

`TypeError: fetch failed` → `SocketError: other side closed`
(`UND_ERR_SOCKET`) in `test:security:checkout-portal-edge-local`, test
#5 ("a garbage bearer token"). Reproduced locally: a pooled Undici
keep-alive connection occasionally gets reused by the test client at
the exact moment the local Edge Runtime/Kong closes it server-side —
confirmed by eliminating the failure entirely (0 failures across
hundreds of requests) by forcing `Connection: close`, versus an
intermittent ~1% (bursty) failure rate with the default keep-alive
`fetch`. This is a client-transport race in test infrastructure only:
never a credential, connection string, or query-result exposure, and
the same Docker image (`supabase/edge-runtime:v1.74.2`) this project
already runs identically on Windows+Docker Desktop and `ubuntu-latest`
— so the local reproduction is directly representative of the real
GitHub runner, unlike 5S.17's CLI-binary-specific bug.

### The fix, and why a generic retry was explicitly rejected

`Connection: 'close'` added to all 11 real fetch-call sites across the
6 local Edge-Runtime-backed test suites
(`security-tests-billing/checkoutPortalEdgeLocal.test.ts`,
`webhookEdgeLocal.test.ts`; `security-tests-data/deleteAccountEdgeLocal.test.ts`,
`exportHouseholdEdgeLocal.test.ts`; `security-tests-fx/fxEdgeLocal.test.ts`,
`fxMockGate.test.ts`). Two PostgREST-only call sites that never touch
the Edge Runtime were correctly left untouched. A generic retry inside
the shared `call()`-style helpers was considered and rejected: these
same helpers execute real mutations (checkout-create, portal-link,
delete-account, webhook delivery) elsewhere in the same test files, and
a socket close does not prove the server never processed the request —
blindly retrying could double a real mutation. The header change alone
only affects TCP connection reuse, never what is sent or how a response
is interpreted, so it carries none of that risk.

### Validation

All 9 local security suites green: pgTAP (468/468, unchanged),
`auth-boundary` (18), `fx-edge-local` (8, 5 real + 3 new), `fx-concurrency`
(3), `fx-mock-gate` (14, 10 real + 4 new), `billing-concurrency` (1),
`webhook-edge-local` (16, 13 real + 3 new), `export-edge-local` (6, 4
real + 2 new), `delete-account-edge-local` (16, 13 real + 3 new).
`checkout-portal-edge-local` specifically: **21 consecutive full runs**
(20 scripted + 1 manual confirmation), every run 19/19 real assertions
green, **zero** `UND_ERR_SOCKET` across all of them. A standalone
200-request concurrent proof (mirroring the exact scenario that produced
5/100 failures in 10C.6a) completed **200/200** clean with
`Connection: close`. 19 new regression tests added (mocked global
`fetch`, no Docker required) capturing the real request options each
helper sends — never a source-text regex — covering the header itself,
every other preserved header/method/body, and that a simulated socket
error still propagates as a real failure rather than being silently
retried. `npm test` (1869, unchanged), `npm run test:scripts` (112,
unchanged), lint/typecheck/build all pass unchanged.

### A second, unrelated `npm audit` drift — confirmed unrelated, deliberately not fixed here

Mid-etapa, two new findings appeared: `nanoid` (GHSA-2v37-7h3g-55p8,
"custom generators can loop indefinitely when size is zero") and a
**reissued** `react-router` advisory (GHSA-qwww-vcr4-c8h2 — a new GHSA
id for the same underlying class of finding as the one already in the
baseline, which the diff correctly reports as resolved). Confirmed pure
advisory-database drift, structurally identical to 5S.17's own `js-yaml`
precedent: `package.json` and `package-lock.json` are byte-identical to
before this etapa — nothing was installed, updated, or removed. Fixing
either would require a dependency change, explicitly forbidden in this
etapa's own scope (`Nu instala și nu actualiza dependențe`). Left for
its own separate triage etapa, exactly as 5S.17's `js-yaml` finding was
(Etapa 10C.2a → 10C.2b) — never added to the baseline to hide it, and
never silently ignored either.

### What is, and is not, proven

The second real GitHub run proves 5S.17's fix works for real on
`ubuntu-latest` (the exact previously-crashing suite passed), and
independently proves a second, different bug exists in the same job.
This etapa's fix for that second bug is validated thoroughly, but — like
5S.17 — has not yet been confirmed on the real GitHub runner itself.
**A third real `supabase-local.yml` dispatch is required to confirm
both fixes together on GitHub, and is explicitly not requested here —
it remains pending separate, explicit user approval.** Because of the
unrelated audit drift above, the very next `ci.yml` run on GitHub is
expected to fail on that finding, independent of anything in this
etapa — reported as an anticipated, explained outcome, not a surprise.

### Zero remote/deploy/push (this fix's own validation work)

No Supabase remote contact, no `--linked`, no `db push`/`migration
repair`/`functions deploy`/`secrets set`. No Lemon Squeezy contact, no
deploy, no DNS change, no force-push. No third `supabase-local.yml`
dispatch. Only the 6 test files listed above and this documentation
were touched — zero application code, zero Edge Function, zero
migration, zero dependency. `.claude/` was never read, modified, or
staged.

### Verdict

**ETAPA 10C.6b — Connection: close fix COMPLETE AND VALIDATED LOCALLY
(21/21 clean checkout-portal-edge-local runs, 200/200 concurrent proof);
GitHub confirmation PENDING a separately-approved third dispatch. An
unrelated npm audit drift (nanoid, react-router) is expected to fail
the next CI run and is deliberately left for its own follow-up etapa.**

## 5S.19 — Etapa 10C closeout: the npm audit drift fix and the third real GitHub Supabase-local run — CLOSED

**Status: the audit drift 5S.18 deliberately left open is now fixed, and
the third, separately-approved `supabase-local.yml` dispatch it was
blocking has run for real and succeeded completely. Both the
`dbQueryLocal` fix (5S.17) and the `Connection: close` fix (5S.18) are now
confirmed together on a real GitHub Actions Linux runner. Etapa 10C's own
scope is fully closed.**

### Etapa 10C.7a — the audit drift, fixed

The `nanoid` (GHSA-2v37-7h3g-55p8) and reissued `react-router`/
`react-router-dom` (GHSA-qwww-vcr4-c8h2) findings 5S.18 identified were
fixed with a minimal, isolated, patch-level dependency bump: `nanoid`
3.3.16 → 3.3.18, `react-router`/`react-router-dom` 7.18.0 → 7.18.2 — both
already inside the semver ranges `package.json` already declared, so only
`package-lock.json` changed (10 insertions/10 deletions; `package.json`
itself untouched). No `npm audit fix`, no override/resolution, no major
upgrade. Commit `c0f010815459582603865f1c5640fab7f6d5df2b` ("fix(deps):
remediate npm audit advisories"). `npm run lint`, `npm run typecheck`, the
full `npm test` suite, `npm run test:scripts`, and `npm run build` were
all re-run green before this commit. CI (run `31316023193`) and E2E (run
`31316023217`) both went green on GitHub against this exact commit.

### Etapa 10C.7b — the third real dispatch, fully green

The third, separately-approved `supabase-local.yml` dispatch (run
`31316661037`, `ubuntu-latest`) on commit `c0f010815459582603865f1c5640fab7f6d5df2b`
succeeded completely: all 20 workflow steps green, pgTAP 468/468, all 9
local security suites green (`auth-boundary`, `fx-edge-local`,
`fx-concurrency`, `fx-mock-gate`, `billing-concurrency`,
`webhook-edge-local`, `export-edge-local`, `delete-account-edge-local`,
`checkout-portal-edge-local` — 105 tests total), zero `UND_ERR_SOCKET`
occurrences anywhere in the run, clean container teardown confirmed. This
is the first-ever fully-green end-to-end run of this workflow. Exactly
three historical `supabase-local.yml` dispatches exist as of this commit
(`31160180908`, `31188150356`, `31316661037`) — no fourth was triggered;
this etapa did not request or run one.

### What this closes, and what it does not

This closes Etapa 10C's own scope: real GitHub CI/E2E/Supabase-local
verification of Etapa 10B's workflows, and every real bug the process of
verifying them for real turned up (O-1, `js-yaml`, `dbQueryLocal`,
`Connection: close`, this audit drift). It does **not** close
`GHSA-qwww-vcr4-c8h2`'s own formal re-evaluation — that advisory's
vulnerable-range narrowing is a distinct, larger question tracked
separately (see the next entry, 5S.20) and as Etapa 11 in
`docs/launch-roadmap.md`.

### Zero remote/deploy

No Supabase remote contact, no `--linked`, no `db push`/`migration
repair`/`functions deploy`/`secrets set`. No Lemon Squeezy contact, no
deploy, no DNS change. `.claude/` was never read, modified, or staged.

### Verdict

**ETAPA 10C.7a/10C.7b — Etapa 10C CLOSED. CI, E2E, and
`supabase-local.yml` are all green on real GitHub Actions for the first
time together. Etapa 10 as a whole is complete and fully GitHub-verified.**

## 5S.20 — `GHSA-qwww-vcr4-c8h2` formal re-evaluation — RESOLVED, CLOSED

**Status: a dedicated, dated re-evaluation of the accepted-risk entry
above (lines 64-108) and of 5S.18/5S.19's own "not resolved"/"tracked
separately" notes. The advisory itself was updated upstream to add a
patch for the 7.x branch, satisfying this exception's own documented
re-evaluation trigger #3. The installed version matches the first patched
version exactly. This finding is now RESOLVED — not merely accepted.**

- **Re-evaluated**: 2026-08-09 (UTC), as Etapa 11A, component B — read-only,
  no dependency change made in this etapa (the fix was already applied in
  Etapa 10C.7a, commit `c0f010815459582603865f1c5640fab7f6d5df2b`).
- **Advisory**: `GHSA-qwww-vcr4-c8h2` — "React Router: RSC Mode CSRF
  Bypass Allows Action Execution Before 400 Response" (`npm`,
  `react-router`).
- **Versions verified**:
  - Installed: `react-router@7.18.2`, `react-router-dom@7.18.2` (`npm ls
    react-router react-router-dom`).
  - GitHub Advisory Database's own current record for this GHSA id (`gh
    api advisories/GHSA-qwww-vcr4-c8h2`, `updated_at: 2026-08-07`,
    `published_at: 2026-07-24`) now lists **two** vulnerable ranges, not
    the single `>= 7.12.0, < 8.3.0` range this document originally
    recorded (lines 69-70): `>= 7.12.0, < 7.18.2` (first patched version
    `7.18.2`) and `>= 8.0.0, < 8.3.0` (first patched version `8.3.0`). The
    advisory was narrowed after publication — a 7.x backport
    (`react-router@7.18.2`, see the advisory's own reference to
    `CHANGELOG.md#v7182`) was released that resolves the CVE without
    requiring the 8.x jump. `7.18.2` is the exact first patched version
    on the 7.x branch, and the installed version is neither `< 7.18.2`
    nor `>= 8.0.0` — it is outside both vulnerable ranges.
- **Commands used**:
  - `npm ls react-router react-router-dom`
  - `npm audit --json` (full run, not `--omit=dev`)
  - `node scripts/security/checkNpmAuditBaseline.mjs` — the exact
    baseline-gated command CI itself runs.
  - `gh api advisories/GHSA-qwww-vcr4-c8h2` — GitHub's own authoritative,
    current advisory record.
  - Checked `package.json` for `overrides`/`resolutions` and for an
    `.npmrc` audit-level suppression — neither exists.
- **Results**:
  - `npm audit --json`: zero findings for `react-router` or
    `react-router-dom` anywhere in the report. The only two packages
    still flagged are `brace-expansion` (high, GHSA-mh99-v99m-4gvg /
    GHSA-rgw5-rvv9-x895) and `postcss` (moderate, GHSA-fxqj-rqcc-2cmp) —
    both pre-existing, already-baselined, unrelated findings, explicitly
    out of scope for this etapa (`Nu extinde etapa la alte finding-uri`).
  - `node scripts/security/checkNpmAuditBaseline.mjs`: exit 0. Output:
    `1 previously-baselined finding(s) no longer present (fixed
    upstream) — informational, not a failure: react-router (advisory
    1124282, was high)` followed by `OK — 5 finding(s) (3 distinct real
    advisories), all already in the baseline, none escalated.` This is
    CI's own gate, independently confirming the finding is resolved, not
    merely absent from one ad-hoc run.
  - No override, resolution, `.npmrc` audit-level change, or baseline
    edit masks this result — the resolution is real, not hidden.
- **Trigger satisfied**: re-evaluation trigger #3 from this document's own
  original entry (line 106-107): *"if a patch is released for the 7.x
  branch (a `7.18.x`/`7.19+` release that resolves GHSA-qwww-vcr4-c8h2
  without requiring the 8.x jump)"* — exactly what `7.18.2` is.
- **Verdict**: **RESOLVED.** `noReactRouterRsc.test.ts` (the defense-in-depth
  guard against ever introducing RSC/SSR/Framework Mode) remains in place
  unchanged — it was never conditional on this advisory's status and stays
  valid regardless. The original accepted-risk entry above (lines 64-108)
  is superseded by this entry for advisory-status purposes; it is left
  in place, unedited, as the historical record of the risk-acceptance
  reasoning that held from Etapa 6B until this re-evaluation, per this
  document's own append-only convention.
- **Zero remote/deploy/dependency change in this etapa**: this is a
  read-only re-evaluation. The fix itself was already applied and pushed
  in Etapa 10C.7a; this entry only formally verifies and closes it out.

## 5S.21 — `fx-rates` CORS handling implemented (§ 5 P1-7) — CLOSED

**Status: `fx-rates` was the only browser-facing Edge Function without any
CORS handling — a real functional gap (a real cross-origin preflight would
have been rejected with 405), not just an unconfirmed policy question. It
now has the exact same allowlist-based CORS handling as `checkout-create`,
`portal-link`, `export-household`, and `delete-account`.**

### Cause

`src/features/fx/fxService.ts`'s `EdgeFxRateProvider.lookup()` calls
`fx-rates` directly from the browser via `supabase-js`
`functions.invoke()`, exactly like `checkout-create`/`portal-link`. A real
browser POST with an `Authorization` header and a JSON body requires a
CORS preflight (`OPTIONS`), which `fx-rates` previously rejected with 405
(`req.method !== 'POST'`), and even a successful POST response carried no
`Access-Control-Allow-Origin` header. `lemon-squeezy-webhook` is the one
other function with no CORS, but deliberately so (server-to-server only,
documented in its own header comment); `fxmockprovider-localtest` is a
local-test-only sibling function, never browser-facing.

### The fix

`parseAllowedOrigins()`/`corsHeaders()` — copied verbatim from
`checkout-create`/`portal-link`/`export-household`/`delete-account`,
reading the already-deployed `MONEIRO_ALLOWED_ORIGINS` secret (no new
secret, no new domain, nothing invented) — added to
`supabase/functions/fx-rates/index.ts`. `OPTIONS` is now handled
explicitly (204 + CORS headers); every existing response (405, 401, 413,
400, 429, 503, the three 200 variants, 500) now carries the computed
`cors` headers. Never `Access-Control-Allow-Origin: *`; the origin is only
ever echoed back when present in the allowlist, exactly like the four
sibling functions. Zero change to authentication, quota, provider, or
caching logic — CORS headers are added, no existing `if` condition was
touched.

### Validation

3 new static structural tests in `src/features/fx/edgeFunctionParity.test.ts`
(28 total in that file, up from 25), mirroring
`checkoutEdgeFunctionParity.test.ts`'s own CORS parity block: never a
wildcard origin; the allowlist is read from `MONEIRO_ALLOWED_ORIGINS`;
`OPTIONS` is handled explicitly. 7 new real local HTTP tests added to
`security-tests-fx/fxEdgeLocal.test.ts` (15/15 in that file, up from 8):
preflight from an approved origin (204 + `Access-Control-Allow-Methods`/
`-Allow-Headers` present — `Access-Control-Allow-Origin` itself is not
asserted locally, since the local Kong gateway forces it to `*`
unconditionally regardless of our own response, the same documented
artifact 5S.18's `checkoutPortalEdgeLocal.test.ts` precedent already
established); preflight from a disallowed origin (204, no per-origin
headers); `GET` still 405 regardless of Origin; no `Origin` header sent
still succeeds with no per-origin headers; a real success response
(cache-hit, zero side effects) to an approved origin carries the headers;
a real error response generated by `fx-rates`' own code (400, invalid
currency, reached with a genuinely valid session token) to an approved
origin also carries the headers — proving CORS headers are not gated on
success; a disallowed origin never weakens authentication (unauthenticated
still 401) nor is granted headers even when the request itself succeeds
(200) — CORS withholds browser-visible headers only, it never blocks
server-side processing. One scenario was deliberately corrected during
validation: a fully-missing/malformed `Authorization` header never reaches
`fx-rates`' own code at all — Supabase's platform gateway (`verify_jwt:
true`, this function's default) rejects it first with its own
`sb-error-code: UNAUTHORIZED_NO_AUTH_HEADER`/`UNAUTHORIZED_INVALID_JWT_FORMAT`
response, carrying no per-origin headers, exactly as for every other
`verify_jwt: true` function — a pre-existing platform characteristic, not
introduced or fixed by this change, and why the "error response carries
CORS headers" test instead uses a genuinely authenticated request that
`fx-rates`' own code rejects.

No regression: `security-tests-fx/fxConcurrency.test.ts` (3/3) and
`fxMockGate.test.ts` (14/14) both re-run green. `npm run lint`,
`npm run typecheck`, `npm run test:scripts` (112, unchanged), the full
`npm test` (1872, up from 1869 — the 3 new parity tests), and
`npm run build` all pass. `npm audit --json` and
`node scripts/security/checkNpmAuditBaseline.mjs` re-run clean (see
5S.20). Local Supabase was started once for this etapa's own validation
(plus one incidental `db reset --local` and a full `stop`/`start` cycle
to clear a stale Kong-upstream-IP artifact from that reset, itself
unrelated to `fx-rates`) and fully stopped afterward — zero containers
remained.

### Zero remote/deploy

No Supabase remote contact, no `--linked`, no `db push`/`functions
deploy`/`secrets set`. `fx-rates` was never deployed by this entry — the
change exists only in this repository until a future, separately-approved
Etapa 12 deploy. F-03 and error-monitoring SDK integration were not
touched.

### Verdict

**ETAPA 11A component C — `fx-rates` CORS CLOSED. All 5 browser-facing,
allowlist-CORS Edge Functions (`checkout-create`, `portal-link`,
`export-household`, `delete-account`, `fx-rates`) now share the identical
CORS implementation. § 5 P1-7 is resolved.**

## 5S.22 — Sentry error monitoring: local, telemetry-off-by-default integration (Decision log #7) — LOCAL ONLY, REMOTE ACTIVATION NOT STARTED

**Status: `@sentry/react` is integrated into the app, but no Sentry
account/organization/project exists, no DSN is configured anywhere in this
repository (tracked or untracked), and nothing this etapa ships makes a
network request to Sentry under any of its own default settings. Remote
activation — a real DSN, a `public/_headers` `connect-src` update, and a
real send-and-verify test — is a separate, later, explicitly-approved
etapa (Etapa 11 is not closed by this entry).**

### Why now, and why local-only

Decision log #7 (`docs/launch-roadmap.md` § 6) is resolved: Sentry,
Developer Free plan, 0 USD/month, one user, error monitoring only (no
performance/tracing product, no Session Replay, no uptime monitoring).
This etapa builds only the inert, privacy-first scaffolding — no external
account was created, and no request to any Sentry-owned domain was ever
made from this machine as part of this work.

### Dependency

`@sentry/react@^10.69.0` (current stable at integration time; pulls in
`@sentry/browser`+`@sentry/core` as regular dependencies — no separate
Replay/profiling/tracing package, no Sentry CLI, no Vite source-map plugin,
no wizard was run). `npm audit`/`node scripts/security/checkNpmAuditBaseline.mjs`
confirm zero new or escalated finding from this install (still exactly the
two pre-existing, unrelated, already-baselined findings — `brace-expansion`,
`postcss`).

### Architecture

- `src/lib/env.ts` — two new variables, following this file's own existing
  `read()`/flag convention: `sentryEnabled` (`VITE_SENTRY_ENABLED === 'true'`,
  default false) and `sentryDsn` (`VITE_SENTRY_DSN`, default `null`).
- `src/lib/monitoring/sentry.ts` — the single init module.
  `shouldInitializeMonitoring(mode, enabled, dsn)` is a pure, directly
  unit-tested gate: `mode === 'test'` is an unconditional kill switch (no
  flag/DSN can override it — Vitest always sets `MODE` to `'test'`);
  otherwise BOTH `sentryEnabled` AND a non-empty `sentryDsn` are required
  (the DSN alone is not sufficient, by design — a leaked DSN in the wrong
  environment can never silently turn monitoring on). `initMonitoring()`
  dynamically `import()`s `@sentry/react` — never a static top-level
  import — so the SDK's own code is only ever fetched in the one case this
  etapa ships with zero of: explicitly enabled with a real DSN outside test
  mode. A thrown error anywhere in this path (a malformed DSN, the import
  itself failing) is caught and never reaches the caller — init failure
  can never block app bootstrap. Called from `src/main.tsx`, deliberately
  not awaited.
- `src/lib/monitoring/redact.ts` — pure, dependency-free redaction/scrub
  functions, unit-tested independently of the SDK entirely (`beforeSend`/
  `beforeBreadcrumb` in sentry.ts just call into this file). This project's
  own rule: prefer complete removal over partial masking.

### What is sent, and what never is

Nothing is sent in this etapa (no DSN). For the future, remote-activated
state, the data model is:

- **Never sent, structurally**: `Sentry.setUser()` is never called anywhere
  in this codebase, and `sanitizeEvent()` additionally deletes `event.user`
  unconditionally as defense-in-depth — no Supabase `auth.uid()`, email, or
  `household_id` can reach an event via this path even if a future
  integration tried to attach one.
- **`dataCollection`, every category explicit** (an omitted key falls back
  to the SDK's own *more permissive* default, confirmed by reading
  `@sentry/core`'s own `resolveDataCollectionOptions()` — never left
  implicit): `userInfo: false`, `cookies: false`,
  `httpHeaders: { request: false, response: false }`, `httpBodies: []`,
  `urlQueryParams: false`, `graphQL: { document: false, variables: false }`,
  `genAI: { inputs: false, outputs: false }`, `databaseQueryData: false`,
  `stackFrameVariables: false` (local variable values inside stack frames
  — a real leak vector for a finance app, e.g. a variable holding a
  balance at the moment of a crash — collected by the SDK's own default
  when unset), `frameContextLines: 0`.
- **`beforeSend`/`beforeBreadcrumb` (`redact.ts`), defense-in-depth on top
  of the above**: drops `request.cookies`/`headers`/`data`/`query_string`/
  `env` and `event.extra` entirely; strips the query string and fragment
  from every URL-shaped field (this app's own REST/RPC calls carry
  `household_id`, row filters, and other identifiers as query
  parameters — `Preferă eliminarea completă`, not partial masking);
  redacts JWT-shaped tokens (Supabase access/refresh tokens, the
  anon/publishable key), `Bearer ...` values, email addresses, and
  UUID-shaped identifiers wherever they appear in an exception message or
  breadcrumb message; drops `headers`/`cookies`/`body`/`request_body`/
  `response_body` keys from breadcrumb data.
- **Integrations**: no tracing (`tracesSampleRate: 0`, no
  `browserTracingIntegration`), no Session Replay
  (`replayIntegration`, never added), no profiling, no feedback widget, no
  automatic logging integration. `BrowserSession` — a *default* SDK
  integration that reports on every page load/route change, not only on
  errors — is explicitly filtered out of the default integration list;
  this module's only job is error monitoring, not usage/session analytics.
  `GlobalHandlers`/`Breadcrumbs`/`Dedupe`/etc. (the rest of the SDK's own
  defaults) are kept, since they are what actually captures genuinely
  uncaught errors — every one of their breadcrumbs still passes through
  `beforeBreadcrumb` above.
- **No `release`** in this etapa — a build-time version stamp needs its
  own CI wiring, deferred to the remote-activation etapa alongside source
  maps (also never uploaded here — no Sentry CLI, no auth token, no
  `sourcemap: true` in `vite.config.ts`).

### Error Boundary integration

`src/components/routing/RouteErrorBoundary.tsx` (the app's single,
top-level `errorElement`, Security Gate 5S.6a) now calls
`captureUnexpectedError(error)` from a `useEffect`, guarded by a ref so a
distinct error is reported exactly once (proven against React StrictMode's
dev-only double-invoke too, not just a single render). The existing
fallback UI, focus management, retry/safe-navigation behavior, and the
"never `console.*` the raw error" rule are all unchanged — `captureUnexpectedError`
is a no-op whenever monitoring never initialized, and its own try/catch
means a reporting failure can never become a second, user-visible error.
A chunk-load error (an already-handled, known deployment artifact — the
boundary offers a reload for it) is deliberately excluded from reporting,
per this etapa's own "don't report already-handled operational conditions
as incidents" rule.

### Tests (42 new, all deterministic, zero network)

`src/lib/monitoring/redact.test.ts` (20): query string/fragment stripping,
JWT/Bearer/email/UUID redaction in text, breadcrumb header/cookie/body
removal, event user/extra/request stripping, breadcrumb sanitization
applied through `sanitizeEvent`. `src/lib/monitoring/sentry.test.ts` (18):
`@sentry/react` fully mocked (`vi.mock`) — no test in this file can reach
a real transport; exhaustive gating matrix for `shouldInitializeMonitoring`
(no DSN, test mode, dev-flag-off, DSN-without-flag, flag-without-DSN, the
one true case); `initMonitoring()` calls `Sentry.init()` with exactly the
config above (asserted field-by-field, including resolving the
`integrations` filter function against a fake default list to prove
`BrowserSession` is the only one removed); a throwing `Sentry.init()` never
rejects/propagates; `captureUnexpectedError()` is a no-op pre-init and
never throws even if the mocked `captureException` itself throws.
`src/components/routing/RouteErrorBoundary.test.tsx` (+4): an unexpected
error is captured exactly once, including under `<StrictMode>`; a
chunk-load error is never reported; the fallback UI is unchanged
regardless. Full suite: `npm test` 1914/1917 (1872/1917 before this
etapa's other tests; 3 pre-existing skips, unchanged), `test:scripts`
112/112 (unchanged), lint/typecheck/build all pass.

### Bundle impact

`@sentry/react` is dynamically imported (never a static top-level import),
so Rollup places it in its own chunk, only ever fetched if
`shouldInitializeMonitoring()` returns true — which, in this etapa, is
never. The always-loaded main chunk grew by ~2.2 KB raw / ~0.9 KB gzip
(wiring code only — env reads, the gating function, the dynamic `import()`
call site, `redact.ts`). The Sentry SDK's own chunk (~494 KB raw / ~163 KB
gzip) is separate and not part of the initial page load. One caveat,
disclosed rather than silently accepted: this project's existing PWA
service worker (`vite-plugin-pwa`, `generateSW` strategy, Etapa 9B)
precaches all built JS chunks by default, so that chunk is still fetched
in the background after install for offline support, even though it is
never executed while monitoring stays disabled — a bandwidth/storage cost
only, never a network call to Sentry or any telemetry. Excluding it from
precaching would mean changing `vite.config.ts`'s Workbox configuration,
which carries its own binding rules (`docs/pwa-architecture.md`) and is
deliberately left untouched by this etapa rather than a drive-by edit.

### Env contract

`VITE_SENTRY_ENABLED` and `VITE_SENTRY_DSN`, both documented in
`.env.example` with no real value, both commented out (absent = disabled).
The DSN is a public per-project ingest address, not a secret (it says
where events go, not who may send them) — but is still not set anywhere,
since no Sentry project exists yet. `SENTRY_AUTH_TOKEN` (the real secret,
used only for CLI/source-map upload) is never configured, never
referenced, and remains explicitly out of scope until the remote-activation
etapa.

### Zero remote/deploy

No Sentry account, organization, or project was created. No DSN was
requested or configured. No test event was sent. No source map was
generated with intent to upload, and no Sentry CLI/auth token was
introduced. No Supabase remote contact, no Cloudflare/DNS change, no
Lemon Squeezy contact, no `workflow_dispatch`. F-03 and Supabase Pro
remain untouched (Decision log #6 — see `docs/launch-roadmap.md` § 6).

### Verdict

**ETAPA 11B.1 — local, telemetry-off-by-default Sentry integration
COMPLETE. Monitoring stays fully inactive until a separate, later,
explicitly-approved etapa configures a real DSN. Etapa 11 as a whole
remains open** (F-03/Supabase Pro activation before public signup, and
Sentry's own remote activation and verification, are both still
outstanding).

## 5S.23 — Sentry remote ingestion verified, privacy-first (Decision log #7, Etapa 11B.2 / 11B.2a) — VERIFICATION ONLY, NOT PRODUCTION-LIVE

**Status: a real Sentry project (`moneiro-web`, Developer Free plan, 0
USD/month, one user) now exists, and the local integration built in Etapa
11B.1 was verified end-to-end against it with three synthetic-only smoke
events, sent from a controlled local build/preview and a temporary Node
harness — never from any real user session. Local monitoring
(`VITE_SENTRY_ENABLED`) was set back to `false` in `.env.local` after
verification. No production `connect-src` update, no Cloudflare/hosting
wiring, and no real user traffic are part of this entry — those remain
Etapa 12 scope.**

### Why this etapa exists

Etapa 11B.1 (§ 5S.22) built the local, telemetry-off-by-default scaffolding
but explicitly deferred "a real DSN...and a real send-and-verify test" to a
separate, later, explicitly-approved sub-etapa. This entry is that
sub-etapa: prove the already-built redaction pipeline (`sanitizeEvent`/
`sanitizeBreadcrumb` in `src/lib/monitoring/redact.ts`) actually holds up
against a real Sentry ingestion endpoint, not just the 42 mocked unit tests
from 11B.1.

### Setup

The product owner created the Sentry project (`moneiro-web`) manually in
the Sentry dashboard and added `VITE_SENTRY_ENABLED=true` and a real
`VITE_SENTRY_DSN` to `.env.local` (untracked, `*.local`-ignored, never
printed or committed, and not disturbed by this entry beyond the flag
being flipped back to `false` afterward). No `SENTRY_AUTH_TOKEN` was ever
created — source maps stay unset in `vite.config.ts`, exactly as in 11B.1.

### Verification method

Rather than clicking through the app to trigger a real error, three
synthetic events were sent from a temporary, scratchpad-only (never
tracked, never committed) Node harness that imports the app's own real
`sanitizeEvent` function directly — the identical function wired as
`Sentry.init()`'s `beforeSend` in `src/lib/monitoring/sentry.ts` — rather
than a reimplementation of the redaction rules. Each harness run supported
a `dry-run` mode (build a deliberately worst-case synthetic event — fake
email, UUID, JWT, `Bearer` token, query string, URL fragment, `user`,
`extra`, request cookies/headers/body — sanitize it with the real
function, and assert the result is clean; zero network calls in this
mode) and a separate `send` mode, guarded by a one-shot sentinel file so a
second invocation of the same harness refuses to re-send. Every event
carried a unique, greppable marker (`MONEIRO_SENTRY_SMOKE_*`,
`MONEIRO_SENTRY_IP_SCRUB_VERIFY_*`, `MONEIRO_SENTRY_GEO_SCRUB_VERIFY_*`)
for unambiguous manual identification in the Sentry UI, and every field in
every event was synthetic or `.invalid`-domain data — no real household,
financial, or account data was ever constructed, let alone sent. A
production build (`npm run build` + `vite preview` on localhost only, not
exposed beyond the local machine) was separately used to confirm the SDK's
own chunk (~494 KB, lazily loaded) is fetched on normal page load while
zero requests reach any `sentry`/`ingest`-matching host absent a captured
error — i.e. the app's default (no-error) behavior still makes no Sentry
network call at all, matching 11B.1's own claim, now checked against a
real DSN rather than an absent one.

### Findings and remediation (Sentry project settings, not app code)

1. **Event #1** (`MONEIRO_SENTRY_SMOKE_*`) — the app-side redaction worked
   exactly as the 11B.1 unit tests predicted: email/UUID/JWT/`Bearer`
   redacted inside the message text, `user`/`extra`/request
   cookies-headers-body-query-string all absent, request URL stripped of
   its query string and fragment. However, Sentry's own server-side
   ingestion had, by default, stored the sending machine's IP address and
   a geolocation derived from it — neither of which originates from the
   event JSON the app sends (the app never attaches a `user` object at
   all; `sanitizeEvent` deletes it unconditionally), but from this Sentry
   project's own default data-collection setting. **Finding: FAIL** — a
   gap in this project's Sentry configuration, not in
   `redact.ts`/`sentry.ts`.
2. **Remediation #1**: `Settings → moneiro-web → Security & Privacy → Data
   Scrubbing → Prevent Storing of IP Addresses` enabled. **Event #2**
   (`MONEIRO_SENTRY_IP_SCRUB_VERIFY_*`) confirmed the IP was no longer
   stored (no `user=ip:...` tag, no stored IP address) — but geolocation,
   derived server-side from the connecting IP at ingestion time
   independent of whether the IP itself is retained, was still present.
   **Finding: partial improvement, still FAIL.**
3. **Remediation #2**: an Advanced Data Scrubbing rule added —
   `Remove → Anything → $user.geo.**`. **Event #3**
   (`MONEIRO_SENTRY_GEO_SCRUB_VERIFY_*`, carrying its own `fingerprint` so
   it groups as a distinct issue from the first two) showed, on manual
   inspection of every event section — User, Request, Breadcrumbs,
   Exception/message, Additional Data, Contexts, Tags — no `User` object,
   no IP address (real or placeholder), no `Geography`/city/country field,
   no `user=ip:...` tag, redacted message/breadcrumb text, no query
   string/fragment/headers/cookies/body on `Request`, no `Additional
   Data`, and a `Contexts` section containing only the technical Trace/
   Span ID (an opaque per-event identifier, not personal data). **Final:
   PASS.**

Both server-side settings (`Prevent Storing of IP Addresses`, the
`$user.geo.**` scrub rule) apply going forward, to events ingested after
they were saved — they do not retroactively rewrite Event #1, which is why
verifying the fix required a fresh event per remediation rather than
re-inspecting the same one later. Events #1 and #2 were left in place in
the Sentry project (not deleted) as the audit trail for this
finding-and-fix sequence; no PII beyond the stored IP/geolocation on Event
#1 specifically was ever at risk, since every other field in every one of
the three events was synthetic throughout.

### What this entry deliberately does not claim or document

No claim is made here about Sentry's organizational data residency (EU or
otherwise) — this was not confirmed by the product owner and is left for a
later, explicit determination. This entry also does not document the DSN
itself, the real IP address that was briefly stored on Event #1 before
remediation, the exact geolocation Sentry derived from it, or any Sentry
dashboard/project URL — all are either secret-adjacent or unnecessary to
prove the point, consistent with 11B.1's own DSN-secrecy framing (the DSN
is a public per-project ingest address, not an auth secret, but is still
kept out of every tracked file, this document included).

### Scope boundaries (unchanged from 11B.1, reconfirmed here)

Replay, performance/tracing, profiling, user feedback widgets, and
automatic breadcrumb-level console/logging capture remain unconfigured —
none were added in this etapa, and none of the three events exercised
them (`tracesSampleRate: 0`, `BrowserSession` filtered out, exactly as in
11B.1). No source map was generated with intent to upload; no
`SENTRY_AUTH_TOKEN` was created. `public/_headers`'s CSP `connect-src` was
not touched — every event in this etapa went to `localhost` (preview) or
directly from a Node script, never through the deployed app's own
CSP-governed origin. No Cloudflare/DNS/hosting change, no Supabase remote
contact, no Lemon Squeezy contact, no `workflow_dispatch`.

### Local state after this etapa

`VITE_SENTRY_ENABLED` was set back to `false` in `.env.local` after
verification (the DSN line itself was left untouched, still present,
still `.local`-ignored) — monitoring is inert again locally, by the same
`shouldInitializeMonitoring()` gate from 11B.1, pending Etapa 12's
production activation (a real `connect-src` update and a hosting-tied,
non-localhost DSN wiring decision, neither of which this etapa made).

### Verdict

**ETAPA 11B.2 / 11B.2a — Sentry remote ingestion verified, privacy-first,
COMPLETE. This is a verification milestone, not a production activation:**
monitoring remains disabled by default locally, `connect-src`/Cloudflare
wiring is untouched, and Etapa 11 as a whole **remains open** on F-03/
Supabase Pro (Decision log #6, deferred to Etapa 12) — the only item still
blocking it.

## 5S.24 — Sentry test-event cleanup: Events #1 and #2 manually deleted (user-confirmed)

**Status: after § 5S.23 was written, the product owner manually deleted,
with explicit approval, the two Sentry issues that had documented the
pre-remediation findings — `MONEIRO_SENTRY_SMOKE_*` (source IP +
geolocation stored) and `MONEIRO_SENTRY_IP_SCRUB_VERIFY_*` (IP redacted,
geolocation still present). This is a user-confirmed manual deletion via
the Sentry dashboard, not something this project's own tooling verified
through the Sentry API — no `SENTRY_AUTH_TOKEN` exists to do so, and none
was created for this purpose. The deletion is irreversible. The third
event, `MONEIRO_SENTRY_GEO_SCRUB_VERIFY_*` (final PASS — zero User/IP/
geolocation), remains retained in the `moneiro-web` project.**

### Why

§ 5S.23's own text described Events #1 and #2 as intentionally left in
place "as the audit trail for this finding-and-fix sequence." That
decision was later revisited by the product owner once the PASS event (#3)
alone was judged sufficient evidence of the final, correct configuration —
retaining events that documented now-fixed privacy gaps (even though every
field besides the transient IP/geolocation was synthetic throughout) was
no longer seen as necessary. § 5S.23 is left unmodified, append-only, as
the historical record of what was found, why the events existed, and how
each remediation was verified; this entry records what changed afterward
and why.

### What remains true after this cleanup

The Sentry project settings that closed the findings documented in
§ 5S.23 are unaffected by this cleanup and remain active:

- `Prevent Storing of IP Addresses`
- Advanced Data Scrubbing rule: `Remove → Anything → $user.geo.**`
- `Data Scrubber` / `Use Default Scrubbers` (already active before
  § 5S.23's work began)

No new Sentry event was sent as part of this cleanup, and none is
authorized beyond the three already recorded in § 5S.23.
`.env.local`'s `VITE_SENTRY_ENABLED=false` state (set at the end of
§ 5S.23) is unaffected by this entry.

### Verdict

**Cleanup complete, documentation-only, zero code/config change. No DSN,
real IP, exact geolocation, or private Sentry URL is recorded here or in
§ 5S.23 — consistent with both entries' own stated scope.**

## 5S.25 — Cloudflare Pages deploy workflow: dormant, guarded, local-only (Decision log #8, Etapa 12A.1)

**Status: `.github/workflows/cloudflare-pages.yml` exists, tracked, and
has never run. No Cloudflare project, account, or authentication exists
from this repository or environment. Every secret/variable the workflow
reads (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
`CLOUDFLARE_PAGES_PROJECT_NAME`, and the production `VITE_*` values) is
unset. This entry documents the workflow's security posture as built —
not a remote activation, which remains entirely separate future work
(`docs/deploy-runbook.md`).**

### Why now

Decision log #8 (`docs/launch-roadmap.md` § 6) is resolved: Cloudflare
Pages Free + Cloudflare DNS Free, Direct Upload via GitHub Actions. This
etapa builds only the inert, guarded automation for that decision — no
account was created, no API call was ever made to Cloudflare from this
environment, and this workflow cannot run except by a human explicitly
dispatching it with two exact-match inputs.

### Trigger and guard sequence

`on: workflow_dispatch` only — no `push`, `pull_request`, `schedule`, or
`workflow_run`, verified both by direct inspection and by
`scripts/ci/cloudflarePagesWorkflow.test.ts`. Four independent guards run,
in this order, before the deploy step is ever reached, and a failing
guard halts the job outright (no `continue-on-error` anywhere in this
file, also test-enforced):

1. **Confirmation phrase** — a required `workflow_dispatch` input must
   match an exact literal string or the job fails immediately, before
   checkout.
2. **Branch** — the job itself is conditioned on
   `github.ref == 'refs/heads/master'`; `workflow_dispatch` can otherwise
   be launched against any branch selected in the GitHub UI.
3. **SHA** — a required input must match `github.sha` exactly, so the
   person dispatching the run must re-affirm the precise commit being
   deployed, not merely "whatever master currently is."
4. **Required production configuration** — `scripts/ci/guardDeployConfig.mjs`
   checks every required value (the two Cloudflare credentials, the
   project name, and the two required `VITE_*` Supabase values) is
   present, and fails closed if any is empty, localhost/loopback-shaped,
   or matches a common unfilled-placeholder pattern (`changeme`,
   `your-...`, `<...>`, `${...}`, etc.) — never printing the value itself,
   only the variable name and a pass/fail verdict. Two conditional checks
   mirror the app's own fail-closed contract (`src/lib/env.ts`):
   `VITE_CAPTCHA_ENABLED=true` requires `VITE_TURNSTILE_SITE_KEY`;
   `VITE_SENTRY_ENABLED=true` requires a well-formed `https://` `VITE_SENTRY_DSN`.
   The pure validation functions are unit-tested with 15 synthetic,
   clearly-fake test cases (`scripts/ci/guardDeployConfig.test.ts`) —
   never real credentials.

A fifth, narrower guard confirms `dist/index.html` exists immediately
after the production build, before the deploy step, so a build that
silently produced nothing never reaches Cloudflare.

### Permissions and secrets

`permissions: contents: read` only — no GitHub Deployments write scope.
The official Cloudflare/`wrangler-action` examples wire
`deployments: write` to pass a `gitHubToken` input for GitHub's own
Deployments UI integration; this workflow deliberately omits that input
entirely; Cloudflare's own deploy record is authoritative and a second,
GitHub-side record was judged not worth the extra scope. Only
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are referenced as
`secrets.*` — the sole two, by design (the app's `VITE_*` values are
already documented elsewhere as public/non-secret and are configured as
GitHub *variables*, not secrets); every other workflow in this repo
still requires zero secrets, unchanged, structurally enforced by
`scripts/ci/workflowSecurity.test.ts`'s pre-existing "zero secrets"
check now explicitly scoped to exclude only this one file.

### Action pinning

`actions/checkout`/`actions/setup-node` reuse this repo's own
already-verified `v4.4.0` pins (`docs/ci-architecture.md` § "Action
pinning"). `cloudflare/wrangler-action@ebbaa1584979971c8614a24965b4405ff95890e0`
(`v4.0.0`) — the current officially-recommended tool for Pages Direct
Upload from GitHub Actions (`cloudflare/pages-action` is deprecated
upstream in its favor) — independently verified the same way (public
`git ls-remote` + `git fetch`/`git show` against a real, dated commit;
full detail in `docs/ci-architecture.md`). `wranglerVersion: '4.120.0'`
is an exact string, never `latest` or a floating range.

### What this workflow deliberately does not do

Never references `public/_headers` (CSP is untouched by this etapa,
structurally enforced). Never configures Cloudflare Pages Functions.
Contains zero reference to Supabase, DNS/nameservers, a real Sentry
event/`SENTRY_AUTH_TOKEN`, or Lemon Squeezy (a dedicated forbidden-pattern
test list in `scripts/ci/cloudflarePagesWorkflow.test.ts` enforces this).
The `production` GitHub Environment is referenced by name only — no
protection rule (required reviewers) is configured from this workflow's
YAML; that remains a separate, later, manual GitHub-settings step
(`docs/deploy-runbook.md` § 3).

### Rollback — documented, not automated

Cloudflare Pages has **no officially documented, stable Wrangler CLI or
REST API rollback command** — confirmed by this etapa's own research
against Cloudflare's current official documentation (`wrangler pages`
only documents `deploy`/`dev`/`download config`; `wrangler rollback` is a
Workers-only command, a different product). Rollback is dashboard-only,
by Cloudflare's own design. Per this etapa's own instruction not to
invent an unsupported script, `docs/deploy-runbook.md` § 8 documents the
real dashboard procedure (identify → verify success → a separate textual
confirmation → execute → post-rollback validation → abandon/recovery
criteria) rather than shipping a script against an interface that does
not exist. A real rollback drill remains Etapa 12's own explicit
acceptance criterion, not satisfied by this entry.

### Verdict

**ETAPA 12A.1 — dormant Cloudflare Pages foundation COMPLETE, local-only,
zero remote action of any kind. Cloudflare project creation, GitHub
Environment/secret configuration, the first real deploy, domain
attachment, DNS/nameserver change, Sentry production activation, and the
real rollback drill are all separate, later, individually-approved steps
(`docs/deploy-runbook.md`). Etapa 12 as a whole remains open** — F-03/
Supabase Pro (Decision log #6) is independent of hosting and remains the
other open prerequisite.

## 5S.26 — Etapa 12A.2/12B.1-12B.4b: Cloudflare project, Supabase production project, migrations, config audit, local reconciliation

**Status: this entry retroactively documents six prior sub-etapas whose
own authorizations forbade tracked changes at the time they ran (each was
remote-execution-only or read-only), plus the local/tracked reconciliation
that closes them. Nothing in the earlier sub-etapas is re-verified here —
this is a documentation-only record of what already happened, written
once tracked changes were authorized.**

### Etapa 12A.2a/12A.2b — Cloudflare Pages project + GitHub Environment

An empty Cloudflare Pages project, `moneiro-web` (Direct Upload,
production branch `master`, Free plan), now exists — created via a
temporary `wrangler login` (pinned `v4.120.0`) OAuth session the product
owner approved in their own browser; this agent never saw a password or
OAuth code. Zero deployments, zero custom domain, zero Pages Functions.
Anti-duplicate checked first (`wrangler pages project list` — empty
before creation). The GitHub `production` Environment was created via the
GitHub API with a deployment-branch policy restricted to exactly
`master` (no wildcard, no other branch) and no required-reviewers rule
(deliberately — see `docs/deploy-runbook.md` § 3). Its two secrets,
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, were created by the
product owner in the Cloudflare dashboard (a token scoped to
`Account → Cloudflare Pages → Edit` only, never a Global API Key) and
saved directly into GitHub's own secret UI — never pasted into chat, never
seen by this agent. The variable `CLOUDFLARE_PAGES_PROJECT_NAME=moneiro-web`
was set via the GitHub API. `.github/workflows/cloudflare-pages.yml`
still shows **zero total runs** as of this entry.

Note: `moneiro-web` is also the name of the unrelated Sentry project from
Etapa 11B.2 (§ 5S.22) — same name, two different platforms, no technical
conflict, flagged here for reader clarity only (already noted in
§ 5S.24).

**Correction (Etapa 12A.3 — Cloudflare inventory reconciliation, docs-only,
read-only, 2026-08-11):** the project name in this entry, `moneiro-web`,
was never confirmed by a live Cloudflare dashboard check — an
inventory/naming error in this report, not a project that existed and
later disappeared. A read-only dashboard audit (product owner screenshots
of the account's Workers & Pages overview and the project's own
Deployments/Metrics/Custom domains/Settings tabs) confirms the account
holds exactly **one** Cloudflare Pages project: **`moneiro`**. It is
Direct Upload (no Git repository connected), serves custom domains
`moneiro.app` and `www.moneiro.app` (both **Active**, SSL enabled) plus
`moneiro.pages.dev`, has **four** historical production deployments all
showing successful status, and its current live deployment's source is
labeled "Enable maintenance mode" — deployed 20 days before this audit,
which explains the public `503` response documented elsewhere in this
file as an earlier finding: a deliberate maintenance state, not a missing
or failed deployment. Cloudflare Pages Metrics for the last 24 hours show
real traffic (627 successful requests, 0 errors), confirming the project
is genuinely live, not dormant.

The GitHub `production` Environment variable `CLOUDFLARE_PAGES_PROJECT_NAME`
is now confirmed, via the GitHub API, set to `moneiro`
(`updated_at: 2026-08-11T13:53:52Z`) — not `moneiro-web` as this entry
originally recorded. Both `.github/workflows/cloudflare-pages.yml` and
`scripts/ci/guardDeployConfig.mjs` read this variable at run time rather
than hardcoding a project name, so **no code change is required** for a
future guarded deploy to target `moneiro`.

Whether `moneiro`'s four existing deployments originate from this
repository is **not established** by this reconciliation. Their
timestamps (20-22 days before this audit) predate or coincide with this
repository's first commit (`b337831`, 2026-07-22, "initialize clean
Moneiro application"), and no `wrangler.toml` or deploy script producing
them exists anywhere in this repository's tracked git history — they most
likely predate this repository's own clean-slate reset. This
reconciliation is strictly docs-only and read-only: no Cloudflare project
was created, no domain was attached or reattached, no secret or variable
was set or changed, and `.github/workflows/cloudflare-pages.yml` was not
dispatched.

A read-only audit of the GitHub `production` Environment against
`scripts/ci/guardDeployConfig.mjs`'s own required-value list found two of
five unconditionally-required values still missing: `VITE_SUPABASE_URL`
and `VITE_SUPABASE_PUBLISHABLE_KEY`. Present and passing:
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (secrets, presence-only
confirmed — values are not readable via the API),
`CLOUDFLARE_PAGES_PROJECT_NAME=moneiro`, and the conditionally-required
pair `VITE_CAPTCHA_ENABLED=true` / `VITE_TURNSTILE_SITE_KEY` (a
real-shaped Turnstile site key is set). `VITE_SENTRY_ENABLED`/
`VITE_SENTRY_DSN` remain correctly unset, matching
`docs/deploy-runbook.md` § 3's own instruction to leave Sentry disabled
until § 7 is separately approved. No value was set by this audit —
read-only only. F-03/Supabase Pro (Decision log #6,
`docs/launch-roadmap.md` § 6) remains untouched and open.

### Etapa 12B.1 — Supabase production audit (read-only, no project existed yet)

A full static audit of `supabase/migrations/` (38 files, filename-ordered),
`supabase/functions/` (8 Edge Functions), and `supabase/config.toml`,
cross-referenced against current official Supabase documentation. Key
findings: exactly one extension required (`pg_cron`); exactly 11
`SECURITY DEFINER` functions, every one justified in its own migration's
comments by the same pattern (the underlying table denies `authenticated`
via RLS deny-all, so a `SECURITY INVOKER` caller could not read what it
needs); exactly one genuinely irreversible operation in the entire
migration set (`finalize_account_deletion`'s household cascade-delete,
gated behind owner+single-member+Free-plan rechecks and `service_role`-only
execute — a deliberate account-deletion feature, not an accidental
migration risk); nothing hardcoded that would fail against a fresh, empty
project (no fixed UUIDs/emails/project refs, no assumed pre-existing data
or users). Region recommendation: `eu-central-1`, matching `moneiro-dev`'s
own already-documented region (`docs/public-site-and-legal.md` § 1.4) —
a recommendation only, no project existed yet to apply it to. Supabase Pro
pricing confirmed at time of audit: $25/month base, $10/month compute
credit included, PITR as a $100/month/7-day-retention **add-on** (not
included), spend caps on by default — full citations in the 12B.1 turn's
own report (not reproduced here to avoid this entry going stale against
Supabase's own pricing page). F-03 (leaked-password protection) confirmed
Pro-plan-gated, no separate cost beyond the Pro subscription itself.

### Etapa 12B.2 — `moneiro-prod` created

Organization `Moneiro Production` (Free plan, id `qwwkjmxbmqjqzjgtkblx`)
and project `moneiro-prod` (ref `ociywxvfqklyvzqlpeab`, region
`eu-central-1`, Free plan) created via `supabase@2.111.0`, authenticated
with a temporary access token the product owner generated and saved to a
local, `*.local`-gitignored file (`.supabase-token.local` and its
successors across the later sub-stages) — read by this agent via shell
variable extraction only, never echoed, never committed. Anti-duplicate
checked first (`orgs list`/`projects list` — neither the org name nor
`moneiro-prod` existed before creation). Supabase's 2-active-free-project
limit was hit on the first attempt (`moneiro-dev` + `saveflow` already
active); with the product owner's separate, explicit authorization,
`saveflow` was paused via the Management API (`POST /v1/projects/{ref}/pause`
— the CLI has no `pause` subcommand in this version) and confirmed
`INACTIVE` before the retry succeeded. The database password was
generated blindly inside a single shell command
(`openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 40`), consumed
directly by the `projects create` call, and never printed, logged, or
stored by this agent anywhere — a fresh, product-owner-known password was
set at the next stage that needed one (12B.3a). `moneiro-dev`'s own CLI
link was read (for the anti-duplicate/inventory checks) but never
modified or queried for data at this stage.

### Etapa 12B.3a/b/c — migrations dry-run, applied, verified

**12B.3a**: `supabase db push --dry-run` (the CLI's own documented
dry-run flag, confirmed via `--help` before use, per this stage's own
stop-condition) against `moneiro-prod` listed all 38 migrations as
pending, zero divergence from the 12B.1 audit's own ordered list, zero
SQL executed (`"dryRun":true`, `"upToDate":false`).

**12B.3b**: a single real `supabase db push` was run. The CLI process was
killed by this agent's own 3-minute Bash-tool timeout (exit 143) after
printing "Applying migration ..." for all 38 files but before its final
success message — an artifact of an insufficient timeout setting, not a
Supabase or migration error. Per this stage's own explicit instruction
("no retry, no repair on any error"), no second `db push` was attempted;
instead, `supabase migration list` (pure read) was run immediately and
confirmed **local == remote for all 38 entries**, including the last
(`20260803114552_harden_account_deletion_saga`) — the migrations had in
fact completed and committed before the kill signal arrived.

**12B.3c**: a further, independent read-only pass, run via
`supabase db query --linked` (Management-API-authenticated SQL,
token-only, no direct Postgres password needed for this mode) confirmed:

- 38/38 `public` schema tables with `rowsecurity` enabled, zero exceptions
  (the 5 views from the 12B.1 audit — `account_balances`, `budget_progress`,
  `transaction_effects`, `account_reserved_totals`, `goal_reserved_totals`
  — correctly use `security_invoker` instead and are outside `pg_tables`).
- 11 `SECURITY DEFINER` functions, names matching the 12B.1 audit exactly:
  `enforce_accounts_active_limit`, `enforce_budgets_active_limit`,
  `enforce_goals_active_limit`, `enforce_receipt_ocr_monthly_limit`,
  `enforce_recurring_rules_active_limit`,
  `enforce_statement_import_monthly_limit`, `finalize_account_deletion`,
  `get_household_entitlements`, `household_plan_snapshot`,
  `purge_expired_deletion_tombstones`, `verify_active_session`.
- Exactly 1 `pg_cron` job: `purge-expired-deletion-tombstones`,
  `0 3 * * *`, active.
- `pgtap` extension: **absent**. Installing it would be a `CREATE EXTENSION`
  SQL statement, outside this stage's own authorization ("no SQL
  changes") — pgTAP was therefore not run, deliberately, and reported as
  such rather than silently skipped or worked around.
- `db advisors --linked --type all`: zero `ERROR`, one `WARN`
  (`authenticated_security_definer_function_executable` on
  `get_household_entitlements` — expected, by-design, already known from
  `moneiro-dev`'s own prior Advisor scan per this document's Etapa
  7C.2d entry), 120 `INFO` (unindexed-FK/unused-index performance notes,
  normal for an empty database).

The CLI's local `supabase link` state was pointed at `moneiro-prod` for
each of the three sub-stages and explicitly restored to `moneiro-dev`
(`ulfiviabgadeeusmyovx`, verified via `supabase/.temp/project-ref` after
each restore) before that sub-stage ended. Every temporary credential
file (`.supabase-migration-dryrun.local`, `.supabase-migration-apply.local`,
`.supabase-verify.local`) was deleted, and every temporary access token
was revoked by the product owner between sub-stages — confirmed by this
agent only that revocation was reported, never independently verified
(revocation itself happens entirely in the Supabase dashboard, outside
this agent's read access).

### Etapa 12B.4a — Auth/Data API/Storage audit (read-only)

Read via the Management API (`GET /v1/projects/{ref}/config/auth`,
`GET /v1/projects/{ref}/postgrest`) and `db query --linked`
(`storage.buckets`) — all three token-only, no DB password needed.
Every response was saved to a temporary scratchpad file outside the
repository, filtered field-by-field against a pre-approved safe-field
allowlist before any value was reported, and deleted immediately after.
Secret-shaped fields present in these API responses
(`smtp_pass`, `jwt_secret`, `external_*_secret`, `sms_twilio_auth_token`,
`hook_*_secrets`) were never extracted, never displayed, never logged —
the extraction script's own field allowlist simply never named them.

**Data API**: exact match with `supabase/config.toml` — exposed schemas
`public,graphql_public`, `max_rows` 1000, extra search path
`public, extensions`. **Storage**: zero buckets, consistent with the app
never using Supabase Storage (12B.1 finding, reconfirmed live). **Auth**:
still entirely platform defaults — Site URL `http://localhost:3000`
(Supabase's own placeholder), empty redirect-URL allow-list, CAPTCHA
disabled (`security_captcha_enabled: false`, provider defaults to the
inactive placeholder `hcaptcha`), SMTP unset (built-in mailer, 2
emails/hour), `password_min_length: 6`, `password_hibp_enabled: false`
(F-03, expected — Free plan). None of these had been touched yet; nothing
in this stage changed any of them.

### Etapa 12B.4b — local/tracked reconciliation

**Password policy**: `supabase/config.toml`'s `minimum_password_length`
raised `6` → `8`. This was not a new decision — the client-side schema
(`src/features/auth/validation.ts`, `newPassword`, `min(8)` plus
lowercase/uppercase/digit/symbol complexity) has required 8 since
Security Gate 5S.4b.1, and `moneiro-dev`'s own remote Auth config was
manually raised to 8 by the product owner in Security Gate 5S.4b.2 (see
that entry, above, for the full before/after table) — only this tracked
file had never been updated to match either. UI validators, unit tests,
and both EN/RO translated error strings (`"Password must be at least 8
characters."` / `"Parola trebuie să aibă cel puțin 8 caractere."`) were
already correct — checked, not modified.

**Redirect URLs for `https://moneiro.app`** (exact, no wildcard — derived
directly from source, not guessed):

| Purpose | Exact URL | Source |
|---|---|---|
| Site URL | `https://moneiro.app` | — |
| Email confirmation (signup + resend) | `https://moneiro.app/auth/verify-email` | `src/features/auth/authService.ts` — `signUp()` and `resendVerification()`, both `emailRedirectTo: redirectTo('/auth/verify-email')` |
| Password reset | `https://moneiro.app/auth/reset-password` | `src/features/auth/authService.ts` — `requestPasswordReset()`, `redirectTo: redirectTo('/auth/reset-password')` |

Both paths are registered real routes (`src/app/routes.tsx`). No
`signInWithOAuth` call exists anywhere in this codebase — every external
OAuth provider is `enabled = false` in `config.toml` — so no OAuth
callback URL applies, and no wildcard is needed or recommended for
production (unlike `moneiro-dev`'s own dev-convenience
`http://localhost:5173/**` wildcard from 5S.4b.2, which stays as-is —
out of scope for this entry, a local-dev-only setting).

Applying this password-length value and this exact redirect-URL list to
`moneiro-prod`'s actual remote Auth config remains dashboard-controlled
future work, not performed by this entry — this stage only closed the
local/tracked lag and documented the exact target values.

### Verdict

**Etapa 12A.2a/12A.2b and 12B.1-12B.4b — all COMPLETE as scoped. Local
config now matches every already-decided value it had lagged behind.
Etapa 12 as a whole remains open**: Edge Function secrets/deploys, Auth
remote configuration (Site URL, redirects, CAPTCHA, SMTP), F-03/Supabase
Pro activation, the first real Cloudflare deploy, domain/DNS, and Lemon
Squeezy Live Mode are all still ahead, each its own separate, explicit
approval.

## 5S.27 — Etapa 12B.4c-12B.5b: Auth PATCH applied, production Turnstile + CAPTCHA wired, non-billing Edge Functions deployed

**Status: this entry documents five further sub-etapas, each executed
with its own manual checkpoint and its own temporary, single-use
credential the product owner generated, used once, and revoked
afterward. No value of any credential — DSN, token, API key, secret,
Site Key, Secret Key, or database password — is recorded anywhere in
this entry.**

### Etapa 12B.4c — Auth config PATCH applied to `moneiro-prod`

A single `PATCH /v1/projects/{ref}/config/auth` call (confirmed, before
use, to be a genuine partial update — omitted fields are left untouched,
not reset) applied exactly the three fields `docs/deploy-runbook.md`'s
own redirect-URL analysis (§ 5S.26) had already derived: `site_url` →
`https://moneiro.app`; `uri_allow_list` → the two exact, non-wildcard
paths (`https://moneiro.app/auth/verify-email`,
`https://moneiro.app/auth/reset-password`); `password_min_length` → `8`.
A before/after read of every other non-secret field (`disable_signup`,
`mailer_autoconfirm`, `password_hibp_enabled`, `jwt_exp`, every
`rate_limit_*`, `security_captcha_enabled`/`security_captcha_provider`,
`smtp_host`/`smtp_port`) confirmed all identical pre- and post-PATCH —
signup stayed enabled, email confirmation stayed required, F-03 stayed
off, CAPTCHA and SMTP stayed untouched.

### Etapa 12B.4d1 — dedicated production Turnstile widget created

A new Cloudflare Turnstile widget, `moneiro-prod-auth`, was created
manually by the product owner in the Cloudflare dashboard (guided by
this agent, executed entirely by the product owner — the widget's Site
Key and Secret Key are shown once, by Cloudflare, only to whoever creates
it, and were never requested or displayed here). Configuration, verified
read-only afterward via `wrangler turnstile widget list` (a list
response that never includes the secret, by Cloudflare's own API design):
mode `managed`, domain `moneiro.app` exclusively, `clearance_level:
no_clearance` (pre-clearance off). An anti-duplicate check (same command)
confirmed zero pre-existing widgets before creation. This widget is
separate from, and has no relationship to, the Turnstile widget already
active on `moneiro-dev` (§ 5S.3c) — a distinct pair of keys for a
distinct project.

### Etapa 12B.4d2 — CAPTCHA wired end-to-end, one discrepancy caught and corrected

Two manual steps, each executed by the product owner: (1) Supabase
Dashboard, `moneiro-prod` → Authentication → Bot and Abuse Protection —
CAPTCHA enabled, provider Cloudflare Turnstile, the new widget's Secret
Key entered directly (never seen by this agent); (2) GitHub → repository
→ Settings → Environments → `production` → Environment variables —
`VITE_CAPTCHA_ENABLED=true` and `VITE_TURNSTILE_SITE_KEY` (the new
widget's Site Key). **The first read-only verification pass found both
GitHub variables missing** — neither had actually been saved to the
`production` Environment on the first attempt. Per this stage's own
stop-on-discrepancy instruction, this agent did not add them itself;
it reported the exact gap and stopped. After the product owner corrected
it, a second verification pass confirmed: exactly 3 Environment
variables (`CLOUDFLARE_PAGES_PROJECT_NAME`, `VITE_CAPTCHA_ENABLED`,
`VITE_TURNSTILE_SITE_KEY`); `VITE_CAPTCHA_ENABLED` exactly `"true"`;
`VITE_TURNSTILE_SITE_KEY` non-empty and matching the real Turnstile
sitekey format (`^0x...`) via a pattern-match boolean check that never
printed the value itself; repository-level secrets/variables still empty
(`0`/`0`); Environment secrets unchanged (`CLOUDFLARE_ACCOUNT_ID`,
`CLOUDFLARE_API_TOKEN` only); `cloudflare-pages.yml` still zero runs.
Supabase's own Auth config was independently re-confirmed
(`security_captcha_enabled: true`, `security_captcha_provider:
"turnstile"`, secret presence-only boolean `true` — value, length,
prefix never read or shown).

### Etapa 12B.5a — Edge Function/secrets billing-dependency audit (read-only)

A fresh, direct re-grep of `supabase/functions/*/index.ts` (not merely a
recollection of the § 5S.26/12B.1 audit) confirmed exactly 3 files
reference any `LEMON_SQUEEZY_*` environment variable: `checkout-create`,
`portal-link`, `lemon-squeezy-webhook`. `delete-account` — despite
reading the `billing_customers`/`subscriptions` tables directly via SQL
for its tombstoning step — reads zero `LEMON_SQUEEZY_*` variable itself,
confirming it has no billing-*provider* dependency, only a dependency on
already-migrated schema. This produced the split acted on in 12B.5b:
`fx-rates`/`export-household`/`account-deletion-status`/`delete-account`
independent of the billing provider; `checkout-create`/`portal-link`/
`lemon-squeezy-webhook` blocked on the Live Mode question
(`docs/billing-architecture.md`'s new entry); `fxmockprovider-localtest`
never deployed to any real project, per its own long-standing rule.

### Etapa 12B.5b — non-billing Edge Functions deployed, secrets set

Three secrets, set in a single `supabase secrets set NAME=VALUE ...`
call (confirmed `"count":3` in the response): `MONEIRO_ALLOWED_ORIGINS=
https://moneiro.app`; `MONEIRO_APP_VERSION=0.1.0` (read directly from
`package.json`'s own `"version"` field, not typed from memory);
`MONEIRO_DELETION_TOMBSTONE_SECRET`, generated inside a single shell
invocation (`openssl rand -base64 32`) and consumed directly by the same
`secrets set` call — the value was never assigned to a variable printed
afterward, never written to any file, and does not appear in this
document or anywhere else. A pre-existing `SUPABASE_DB_URL` secret was
found already present (Supabase's own platform-auto-provisioned secret,
confirmed unreferenced by any function in this codebase) — left
untouched.

Four functions deployed via `supabase functions deploy <name> --use-api`
(server-side bundling — no Docker involved), one at a time, each exactly
once: `fx-rates`, `export-household`, `account-deletion-status`,
`delete-account`. All four came back `"status":"ACTIVE"`,
`"verify_jwt":true` (the correct default — none of the four needed
`--no-verify-jwt`). Post-deploy verification: `secrets list` (names
only) showed exactly the 3 new secrets plus Supabase's standard
auto-provided set (`SUPABASE_URL`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `SUPABASE_JWKS`,
`SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SECRET_KEYS`) — zero
`LEMON_SQUEEZY_*`, zero anything Paddle-related; `functions list` showed
exactly these 4, `ACTIVE`. A safe live HTTP check against each deployed
function's real URL — an `OPTIONS` CORS preflight (no auth needed) and a
`POST` with no `Authorization` header (expects `401`, creates nothing) —
returned `204`/`401` for all four, confirming each is genuinely live,
CORS-correct for the `moneiro.app` origin, and fails closed without a
valid session, without ever creating data or requiring a real user.

The CLI's local `link` state was pointed at `moneiro-prod` for the
duration of each of these five sub-stages and explicitly restored to
`moneiro-dev` (verified via `supabase/.temp/project-ref`) at the end of
each. Every temporary credential file (a distinct `*.local`-gitignored
file per sub-stage) was deleted immediately after use; every temporary
access token was revoked by the product owner and reported back, not
independently re-verified (revocation happens entirely in the Supabase
dashboard, outside this agent's read access — same limitation noted in
§ 5S.26).

### Billing provider blocker (Lemon Squeezy Live Mode) — cross-reference only

Lemon Squeezy Live Mode activation is currently blocked — Lemon Squeezy
cited the account's country of residence (Moldova), a claim that appears
to contradict their own published supported-countries list; the
dispute is open and unresolved. Exploratory-only Paddle onboarding has
begun; no migration decision has been made. This is a billing-provider
fact, not a security/infrastructure one — the full detail lives in
`docs/billing-architecture.md`'s own new entry, not duplicated here.

### Verdict

**Etapa 12B.4c-12B.5b — all COMPLETE as scoped. Production Auth (Site
URL, redirects, password policy, CAPTCHA) and 4 of 8 Edge Functions
(everything independent of the billing provider) are now live on
`moneiro-prod`. The remaining 3 billing-specific functions, their
secrets, F-03/Supabase Pro, SMTP, the first Cloudflare deploy, and
DNS/domain attachment all remain open — the billing-specific functions
additionally blocked on the unresolved Lemon Squeezy Live Mode dispute,
tracked in `docs/billing-architecture.md`, not by anything this project's
own code or infrastructure controls.**

## 5S.28 — Etapa 12B.6a-e: production SMTP (Resend), DNS records, Custom SMTP configured — real test DEFERRED post-deploy

**Status: `moneiro-prod`'s Auth mailer is now Resend (Custom SMTP), the
sending domain `auth.moneiro.app` is DNS-verified, and configuration was
confirmed via safe, non-secret fields only. No real end-to-end test email
has been sent yet — the one attempt made was correctly rejected by
CAPTCHA before any user was created or any email dispatched, and this
entry authorizes no further attempt. No API key, SMTP password, or any
other credential value is recorded anywhere in this entry.**

### 12B.6a — provider audit (read-only)

Resend Free selected over two researched alternatives — Postmark
(100 msg/month free tier, never expires, but no meaningful cost/setup
advantage over Resend at this scale) and Amazon SES (cheapest per-message
cost, but requires manual "production access" approval, gated behind
having SPF/DKIM/DMARC already configured, plus an initial 200/day
sandbox restricted to pre-verified recipients — meaningfully more
onboarding friction than Resend for a project this size). Full citations
in the 12B.6a turn's own report (Resend/Postmark/AWS SES official pricing
and docs pages, not reproduced here to avoid staleness). Local inspection
confirmed the app's own email-triggering surface: `signUp`/
`resendVerification` (`/auth/verify-email`) and `requestPasswordReset`
(`/auth/reset-password`) only — `config.toml`'s `double_confirm_changes`
setting is currently inert (no email-change UI flow exists in this
codebase yet).

### 12B.6b — Resend account and domain created

A Resend account (Free, $0) was created manually by the product owner,
and the sending domain `auth.moneiro.app` (region: Ireland) added —
`Sending` enabled, `Receiving` left disabled, no Auto-configure/Verify
pressed at this stage. Resend generated 4 DNS records (DKIM TXT, SPF
TXT+MX, and an optional DMARC TXT) — inventoried by type/name/purpose
only; no value was written to any tracked file at this stage, per this
sub-etapa's own instruction.

### 12B.6c1 — DNS preflight (public, zero authentication)

Public DNS lookups (Cloudflare's own DoH resolver, zero credentials)
established the real starting state: `moneiro.app`'s nameservers are
**already** Cloudflare's (`ryleigh.ns.cloudflare.com`,
`tom.ns.cloudflare.com`) — a fact `docs/deploy-runbook.md` § 6 and
Decision log #8 had assumed was still a future step; noted here for
reconciliation, not corrected in those documents by this entry. The root
domain already carries a Namecheap Private Email MX/SPF setup (unrelated
to and unaffected by anything in this sub-etapa). `auth.moneiro.app` was
completely empty. Zero conflicts existed for any of Resend's 4 target
hostnames. The DMARC record name Resend displayed (`_dmarc`, without the
`.auth` suffix the other three records had) was flagged as a genuine
ambiguity, not resolved by assumption — left for the product owner to
clarify before applying anything.

### 12B.6c2 — DNS records applied, with two real, honestly-reported incidents

**Clarification received**: `_dmarc` is relative to the verified domain
`auth.moneiro.app`, so the correct Cloudflare-zone-relative name is
`_dmarc.auth` (→ `_dmarc.auth.moneiro.app`), not the bare root.

**Incident 1 — Resend's Cloudflare "Auto configure" OAuth integration
failed silently on its first attempt**: after authorization, no records
appeared in Cloudflare (confirmed both via public DNS and directly in
the Cloudflare dashboard) for over 20+ seconds — well beyond what a
same-provider (Cloudflare-hosted zone, Cloudflare's own resolver) change
should take. A second Auto-configure attempt was initiated per the
product owner's explicit one-more-try authorization; its Cloudflare
consent screen revealed the first attempt had **in fact succeeded**,
just with a longer-than-expected propagation delay — the second attempt
was proposing to delete-and-recreate the exact same 3 records (MX/DKIM
TXT/SPF TXT) already correctly in place. The product owner correctly
chose **Cancel** rather than authorize an unnecessary delete-and-recreate
of records already live. Zero duplicate records resulted. DMARC was never
part of Resend's Auto-configure batch in either attempt — it is not
offered through that flow at all, confirmed from the Cloudflare consent
screen's own record list (3 records, never 4).

**Incident 2 — the manually-added DMARC record appeared twice**: after
adding `_dmarc.auth.moneiro.app` by hand in the Cloudflare dashboard, a
second, functionally-identical TXT record (`v=DMARC1; p=none;`) appeared
at the bare root `_dmarc.moneiro.app`, which every prior check (this
sub-etapa's own baseline included) had confirmed empty. The exact
mechanism is unconfirmed — this agent never had Cloudflare write access
at any point in this sub-etapa (only public, unauthenticated DNS
lookups), so it could not have created it. **Explicit product-owner
decision: kept, not deleted** — `p=none` is monitoring-only (no
quarantine/reject), so it introduces DMARC visibility for the
pre-existing Namecheap-sent root mail (which had none before) rather
than any blocking risk. **Flagged for a later, real verification**: does
this permissive root DMARC record actually produce correct SPF/DKIM
alignment results when inspected in a real received email's headers —
not assumed here.

A further, unrelated discovery surfaced while reviewing the full
Cloudflare record list: `moneiro.app`'s root **is** a `CNAME` to
`moneiro.pages.dev`, **Proxied** — per the product owner's own explicit
correction, this proves only that the root points at Cloudflare Pages'
generic domain, **not** that it is specifically attached to the
`moneiro-web` project from Etapa 12A.2a; that association is unconfirmed
and requires its own separate, read-only dashboard check, not performed
here. A `pay.moneiro.app` subdomain (billing/checkout-related, pre-
existing) was also noted and left untouched, out of scope.

**Resolved (Etapa 12A.3, docs-only reconciliation, 2026-08-11):** the
separate, read-only dashboard check this paragraph called for has now
been performed (product owner screenshots of the Cloudflare Pages
project's Deployments/Custom domains/Settings tabs). It confirms the
account holds exactly one Cloudflare Pages project, named **`moneiro`**
(not `moneiro-web` — see § 5S.26's own corrected entry), with
`moneiro.app` and `www.moneiro.app` both listed as **Active** custom
domains with SSL enabled directly on that project. This settles the
domain-association question this paragraph left open: the root CNAME
does reach a real, specifically-attached Cloudflare Pages project — just
not the one originally named in Etapa 12A.2a's report.

Final state, publicly verified: all 4 Resend-required records
(DKIM, SPF TXT, SPF MX, DMARC-auth) resolve correctly; root MX/SPF/A
unchanged throughout every incident.

### 12B.6d — Supabase Custom SMTP configured

Both the Resend API key and every Supabase SMTP field (including the
password) were entered directly by the product owner in their respective
dashboards — never through this agent, matching the credential-handling
pattern used for every other secret in Etapa 12B. Verified afterward via
the Management API, non-secret fields only: `smtp_host: smtp.resend.com`,
`smtp_port: 465`, `smtp_user: resend`, `smtp_admin_email:
no-reply@auth.moneiro.app`, `smtp_sender_name: Moneiro`,
`smtp_max_frequency: 60` (seconds — Supabase's own post-custom-SMTP
default, up from the built-in mailer's far stricter 2/hour). `smtp_pass`
presence confirmed as a boolean only — value, length, and prefix never
read.

### 12B.6e — real test email attempt: CAPTCHA correctly blocked it — DEFERRED POST-DEPLOY

A single real-signup attempt (`POST /auth/v1/signup`, using only the
`anon`/publishable key — the `service_role` key was deliberately never
fetched, retrieved, or used anywhere in this sub-etapa) to the product
owner's own real email address was rejected: `HTTP 400`,
`error_code: captcha_failed`. **Zero user was created, zero email was
sent** — the security control built in Etapa 12B.4d1/12B.4d2
(`security_captcha_enabled: true`) correctly rejected an unauthenticated,
non-browser signup attempt with no Turnstile token, exactly as designed.
The single-email authorization this sub-etapa carried was therefore never
consumed.

**Verdict: DEFERRED POST-DEPLOY.** No workaround was taken — `service_role`
was not fetched, CAPTCHA was not disabled, and no second attempt was made.
The real end-to-end SMTP test (exactly one email) will be re-attempted
after the first real Cloudflare deploy, through the live `moneiro.app`
application, where a human can actually solve the real Turnstile widget
in a browser — the only way to exercise this path without either
touching `service_role` or weakening a security control this project
deliberately built.

### Cleanup, every sub-stage

Every temporary credential file (`.supabase-smtp-test.local` and its
per-sub-stage predecessors) was deleted; every temporary scratchpad JSON
file holding API responses (including the one briefly holding the
`api-keys` list, which contains `service_role` alongside `anon` in the
same payload) was deleted immediately after the one non-secret field
(`anon`'s value) was extracted — confirmed via Node.js JSON parsing
rather than fragile regex, after an initial regex-based extraction
attempt failed harmlessly (extracted nothing, touched nothing) and was
corrected. The Supabase CLI's local `link` state was not touched in this
sub-etapa (only direct Management/Auth API calls were used, no `link`
performed) — `moneiro-dev` remained the local link throughout, unchanged.

### Verdict

**Etapa 12B.6a-12B.6d — COMPLETE. Production SMTP is fully configured and
verified via safe fields; DNS is verified in Resend. Etapa 12B.6e —
DEFERRED POST-DEPLOY, zero email sent, zero side effect, zero credential
shortcut taken.** Two real operational incidents (Auto-configure's silent
propagation delay; the duplicate root DMARC record) were found and
reported transparently rather than glossed over. One documentation debt
remains open for a later reconciliation pass: `docs/deploy-runbook.md`
§ 6's nameserver-migration framing is stale (delegation already
happened). The root `moneiro.app` → `moneiro.pages.dev` CNAME's exact
project association, flagged as unconfirmed above, was resolved in Etapa
12A.3 — see this section's own "Resolved" paragraph earlier in this
entry.

## 5S.29 — Etapa 12A.6a: production/preview disambiguation in the deploy workflow — LOCAL-ONLY, ZERO DISPATCH

**Status: `.github/workflows/cloudflare-pages.yml` still shows zero total
runs. This etapa is a workflow/test/docs change only — no Cloudflare
project, DNS, Supabase, or GitHub Environment was touched, and the
workflow was not dispatched.**

**Problem.** `wrangler pages deploy`'s own command reference documents
`--branch` only as "the name of the branch you want to deploy to" — it
does not document what happens when `--branch` is omitted, including in
a GitHub Actions checkout, which is a detached HEAD (no named branch).
The workflow built in Etapa 12A.1 never passed `--branch` at all,
relying on whatever wrangler's unspecified default resolves to. Separately,
this Cloudflare Pages project's own configured Production branch is the
literal string `production` (confirmed via dashboard screenshot, Etapa
12A.3/12A.4), while this repository's only real branch is `master` — a
mismatch between "the branch guard on this repository" (`github.ref ==
'refs/heads/master'`) and "the Cloudflare branch a deploy is attributed
to" that the original workflow never made explicit, and that Cloudflare's
own docs do not resolve for the omitted-flag case. Left alone, a first
real dispatch would have deployed to *whatever* branch wrangler infers —
possibly matching the Production branch by coincidence, possibly not —
with no way to know in advance which one without executing a real,
undocumented-behavior deploy.

**Fix — fail closed, never rely on the undocumented default.** A new
required `target` input (`type: choice`, options `preview`/`production`,
`default: preview`) drives a new `resolve-branch` step that maps
`target: production` → `--branch=production` (must match the project's
configured Production branch exactly) and any other value →
`--branch=prelaunch-validation`, always passed explicitly to `wrangler
pages deploy`. Per Cloudflare Pages' own documented behavior
(Configuration → Preview deployments): "Any custom domains, as well as
your `<project>.pages.dev` site, will not be affected by preview
deployments" — confirmed via Cloudflare's official docs (fetched during
this etapa) — so `prelaunch-validation` is guaranteed isolated from
`moneiro.app`, `www.moneiro.app`, and the bare `moneiro.pages.dev`
regardless of what the old, implicit default would have done.

**Guard-rails against selecting `production` accidentally**, layered
rather than single-point:
1. `target` is a `type: choice` dropdown, not free text — no typo path
   to an unintended value; the schema itself only allows `preview` or
   `production`.
2. `default: preview` — the safe option, not the live one, is what a
   dispatch defaults to if a caller somehow omits the input.
3. A dedicated `Guard — target is a recognized value` step still
   independently re-validates the value server-side (never trusts the
   UI/schema alone), before anything else runs.
4. **Distinct confirmation phrases per target** — `DEPLOY MONEIRO TO
   CLOUDFLARE PRODUCTION` (unchanged since Etapa 12A.1) for `production`,
   `DEPLOY MONEIRO PREVIEW TO CLOUDFLARE` for `preview` — enforced by
   `Guard — confirmation phrase matches the selected target`, which
   branches on `target` to pick which phrase is required and fails closed
   on any mismatch, including presenting the *other* target's correct
   phrase. Selecting `production` while typing preview's phrase (or vice
   versa) refuses the run.
5. Every guard from Etapa 12A.1 is unchanged and still present, in the
   same fail-closed style: branch guard (`github.ref ==
   'refs/heads/master'`), SHA-match guard, and the required-production-
   configuration guard (`scripts/ci/guardDeployConfig.mjs`, itself
   unmodified this etapa — branch/target has no bearing on which
   Cloudflare/Supabase/Sentry values are required).

**Verification.** `scripts/ci/cloudflarePagesWorkflow.test.ts` grew from
34 to 47 structural (regex-over-raw-YAML, this repo's established
convention — see that file's own doc comment) assertions covering: the
`target` input's shape/default/options, both confirmation phrases present
and distinct, the `resolve-branch` step's exact target→branch mapping,
guard step ordering (target validity gates the confirmation-phrase guard;
branch resolution runs only after all four input guards), and the deploy
command's exact final string (`--project-name=... --branch=${{
steps.resolve-branch.outputs.branch }}`, never a hardcoded or omitted
`--branch`). All existing structural invariants (action pinning,
`contents: read`-only permissions, no Deployments-write scope, Wrangler
version pinned to an exact release, no `continue-on-error`, npm `ci`-only,
CSP/DNS/Supabase/Sentry-CLI/Lemon-Squeezy absent from this file) were
re-run unmodified and still pass. Full repo-wide validation this etapa
(lint, typecheck, `npm test`, `npm run test:scripts`, `npm run build`,
`npm run test:security:audit-baseline`) — see the etapa's own commit for
the exact green run.

**Explicitly not done, and not implied, by this etapa**: no
`workflow_dispatch` (preview or production), no Cloudflare/DNS/Supabase
change, no GitHub Environment secret/variable change. F-03 (leaked-
password protection) and Supabase Pro activation (Decision log #6,
`docs/launch-roadmap.md` § 6) remain untouched and open — resolving the
deploy-workflow ambiguity and proving a safe preview path does not open,
and must never be read as opening, public signup. `docs/deploy-runbook.md`
§ 4 now documents the two-phase preview-then-production dispatch sequence
and restates this signup gate explicitly at the point a real deploy would
otherwise be run.

## 5S.30 — Etapa 12A.6b: first real Cloudflare Pages preview dispatch — EXECUTED, PREVIEW ONLY

**Status: `.github/workflows/cloudflare-pages.yml` now shows exactly one
total run — `31549063804`, `target: preview`, `completed`/`success`. No
second dispatch has occurred. `moneiro.app`, `www.moneiro.app`, and the
bare `moneiro.pages.dev` were never touched by this run, per Cloudflare
Pages' own documented preview-deployment isolation already cited in
§ 5S.29.**

**What ran.** A `workflow_dispatch` on branch `master`, `target: preview`,
`sha: 53d5c5eb06953ca747396b9fd6cce34e40509faf` — the same commit CI
(run `31512674322`) and E2E (run `31512674324`) had already confirmed
green on. Every job step ran and succeeded, in this exact order: `Guard —
target is a recognized value`, `Guard — confirmation phrase matches the
selected target`, `Guard — branch is really refs/heads/master`, `Guard —
sha input matches the commit this run actually targets`, `Resolve the
Cloudflare Pages branch for the confirmed target` (resolved to
`prelaunch-validation`, per § 5S.29's mapping), `Checkout`, `Set up Node`,
`Guard — required production configuration is present and plausible`,
`Install dependencies`, `Build (production, real VITE_ configuration)`,
`Guard — build output exists at dist/`, `Deploy to Cloudflare Pages
(Direct Upload)`. Job conclusion: `success`. Total run time: 81 seconds
(`2026-08-12T00:07:20Z` → `2026-08-12T00:08:41Z` UTC).

**Result.** The preview build is reachable at
`https://prelaunch-validation.moneiro.pages.dev` (the project's
configured preview alias) and at a per-deployment hash URL,
`https://60593e25.moneiro.pages.dev`.

**Explicitly not done, and not implied, by this etapa**: no `target:
production` dispatch, no DNS/Cloudflare custom-domain change, no GitHub
Environment secret/variable write (this run only *read* the
already-configured `production` Environment's secrets/variables, exactly
as `cloudflare-pages.yml` has always done — nothing was set or changed by
this etapa). Independent, read-only public verification of what this
dispatch actually deployed is Etapa 12A.6c (§ 5S.31, below) — this
entry records only the dispatch/workflow-run evidence itself.

## 5S.31 — Etapa 12A.6c: local read-only validation of the preview deployment — COMPLETE

**Status: strictly read-only. Zero `workflow_dispatch`, zero Cloudflare
API write, zero DNS write, zero Supabase contact, zero GitHub Environment
change, zero tracked-file modification. `.claude/` — the sole untracked
path in the working tree — was not opened, read, or modified.**

**Why this etapa exists as its own entry.** A prior attempt at this same
validation ran in a cloud-hosted Claude Code Web session. Every public-URL
check in that session (plain HTTPS `GET` requests to the two preview
domains below) failed identically, with the session's own outbound
`HTTPS_PROXY` returning HTTP 403 for those specific domains. That is an
egress restriction of that cloud container, confirmed to be unrelated to
Cloudflare, DNS, or this application — the workflow run itself (§ 5S.30)
had already completed with `conclusion: success` on the Cloudflare/GitHub
side regardless of what any later local check could or couldn't reach.
This session ran on the product owner's own local machine, outside that
proxy, and repeated the identical checks successfully.

**Preflight (re-)confirmed**: branch `master`; HEAD
`53d5c5eb06953ca747396b9fd6cce34e40509faf`; HEAD identical to
`origin/master` after a read-only `git fetch`; zero tracked
modifications; CI `31512674322` and E2E `31512674324` both
`completed`/`success` with `headSha` matching; `cloudflare-pages.yml`
confirmed to have exactly one total run (`31549063804`); zero
`queued`/`in_progress` workflow runs of any kind.

**Preview verification** (`https://prelaunch-validation.moneiro.pages.dev`
and `https://60593e25.moneiro.pages.dev`, both domains checked
independently):
- Both return HTTP `200` and serve byte-identical Moneiro app markup
  (`<title>Moneiro</title>`, `<div id="root">`) — confirmed by direct
  `diff`.
- Full expected security-header set present on every response checked
  (`/`, hashed JS/CSS, `manifest.webmanifest`, `sw.js`, `/app/today`):
  `content-security-policy`, `strict-transport-security`,
  `x-frame-options: DENY`, `x-content-type-options: nosniff`,
  `permissions-policy`.
- Hashed build assets (`assets/index-*.js`, `assets/index-*.css`) return
  200 with `Cache-Control: public, max-age=31536000, immutable`;
  `manifest.webmanifest` returns 200 with
  `Content-Type: application/manifest+json`; `sw.js` returns 200 with
  `Cache-Control: no-cache`.
- SPA fallback verified: `/app/today` returns 200 and serves the same
  app-shell HTML as `/` (identical `ETag`) — not a 404.
- The two preview URLs were cross-checked against each other and found to
  share identical `ETag`s on `/`, the JS asset, the CSS asset, and
  `manifest.webmanifest` — confirming both serve the exact same
  deployment/build, not two different artifacts.

**Configuration verified in the real, deployed JS bundle** (not `dist/`
locally — the actual bytes served from the preview URL): the bundle
contains `ociywxvfqklyvzqlpeab.supabase.co` (`moneiro-prod`'s own project
ref, per Etapa 12B.2) and a key with the `sb_publishable_` prefix — this
document does not reproduce the key's full value, since a publishable key
being *present* is what matters here, not its literal bytes; it is
unambiguously a publishable key, never `service_role`/secret-shaped.

**Absence confirmed by a full-bundle search**: zero occurrences of
`moneiro-dev`, `service_role`, `sb_secret_` followed by any value, any
legacy signed JWT (`eyJ...` three-segment token), or any real Sentry DSN.
The bundle's only Sentry-related strings are the literal, empty
`VITE_SENTRY_DSN:""` / `VITE_SENTRY_ENABLED:""` build-time placeholders —
consistent with Sentry remaining fully disabled pending Decision log #7's
still-open, separately-gated production-activation step (§ 5S.23/§
5S.24). The bundle's only `localhost` occurrences are generic
`supabase-js` SDK internals (a default fallback URL string and a
hostname-classification regex used for cookie-domain logic) — library
code, not this app's runtime configuration; no operational pointer to a
local server exists anywhere in the shipped bundle.

**Production reconfirmed unaffected**: `https://moneiro.app`,
`https://www.moneiro.app`, and `https://moneiro.pages.dev` all still
return `503` with `Retry-After: 86400`, `Cache-Control: no-store,
no-cache, must-revalidate`, and `X-Robots-Tag: noindex, nofollow`,
serving the same "Moneiro — Under maintenance" page as before Etapa
12A.6b's dispatch — the preview deploy did not promote, and cannot by
Cloudflare's own design promote, anything to these domains.

**Explicitly not done, and not implied, by this etapa**: no
`workflow_dispatch` of any kind, no retry/redeploy, no production deploy,
no Cloudflare/DNS/GitHub Environment/Supabase write, no signup/CAPTCHA/
SMTP test, no Sentry event, no Docker/local Supabase. This etapa closes
the read-only verification loop for Etapa 12A.6b's dispatch only — it
does not authorize, and must not be read as authorizing, a production
dispatch or any remaining Etapa 12 blocker (F-03/Supabase Pro, the
deferred real SMTP retest, Sentry production activation, Lemon Squeezy
Live Mode).

## 5S.32 — Etapa 12C.1/12C.2a: Supabase Pro preflight (read-only) and invite-only beta architecture audit — BLOCKED / DEFERRED POST-PREMIUM, PRE-BETA

**Status: zero Supabase upgrade, zero cost, zero Auth change, zero code
change. Both sub-etapas below were read-only/audit-only; this entry (part
of Etapa 12C.2b's documentation reconciliation) is itself docs-only.**

### Etapa 12C.1 — Supabase Pro preflight (read-only)

A read-only preflight for a possible upgrade of the `Moneiro Production`
organization (id `qwwkjmxbmqjqzjgtkblx`, owning `moneiro-prod`, ref
`ociywxvfqklyvzqlpeab`) to Supabase Pro, to close F-03, without activating
anything. Current official pricing was re-confirmed against
`supabase.com/pricing` (fetched live): **$25/month, organization-level
billing** (not per-project), **$10/month compute credit included** (one
Micro instance), **PITR a separate $100/month/7-day-retention add-on**
(not included) — unchanged from the Etapa 12B.1 citation. Confirmed
structurally that `Moneiro Production` is a wholly separate organization
from `Parabellum333's Org` (id `iakjsoykplwivubyvwap`, owning
`moneiro-dev`/`saveflow`/`agos-green-erp`) — Supabase's own
organization-scoped billing model means an upgrade of one cannot bill or
affect the other. A real environment limitation was found and reported,
not glossed over: this session's connected Supabase MCP token only has
access to `Parabellum333's Org` — `list_organizations`/`list_projects`
via that connection do not return `Moneiro Production` or `moneiro-prod`
at all, so this session could not read that organization's live
dashboard/billing state directly; that verification remains the product
owner's own manual step. A full F-03 technical activation plan was
documented (`PATCH /v1/projects/{ref}/config/auth` with
`password_hibp_enabled: true` via the Management API, or the equivalent
Dashboard toggle — the same endpoint already proven as a genuine partial
update in Etapa 12B.4c, § 5S.27; a before/after read-only verification;
a synthetic-user test plan — one known-compromised password rejected,
one strong synthetic password accepted, CAPTCHA still enforced; a
cleanup step). A step-by-step manual checkpoint (open the correct
organization, verify the project, verify the displayed amount, select
Pro) was handed to the product owner, explicitly stopping **before**
payment confirmation. Zero upgrade, zero cost, zero Auth change.

### Etapa 12C.2a — invite-only beta architecture audit

**Scop**: design and build a local, fail-closed `VITE_PUBLIC_SIGNUP_ENABLED`
gate plus the supporting Cloudflare deploy-guard wiring, so a future beta
could run invite-only on Supabase Free without F-03. The etapa's own
instructions required a code+docs audit of the existing auth/invite
architecture *before* any implementation, with an explicit instruction to
stop after the audit if administrative invites turn out incompatible with
the current architecture or need a major unforeseen change.

**The audit found exactly that — confirmed directly from the installed
`@supabase/auth-js` SDK's own source and doc comments** (`node_modules/
@supabase/auth-js/dist/module/`), not assumed and not sourced from
third-party content:

1. `GoTrueAdminApi.js`'s own JSDoc for `inviteUserByEmail` states: *"Note
   that PKCE is not supported when using inviteUserByEmail. This is
   because the browser initiating the invite is often different from the
   browser accepting the invite..."* — this app's Supabase client is
   configured PKCE-only (`src/lib/supabase/client.ts`, `flowType:
   'pkce'`), with no alternate flow path.
2. `GoTrueClient.js`'s session-exchange code (`_exchangeCodeForSession`,
   `_initialize`) only emits the `PASSWORD_RECOVERY` event when
   `redirectType`/`type` is exactly `'recovery'`; any other value —
   including `'invite'` — emits `SIGNED_IN` instead.
3. `ResetPasswordPage`/`AuthProvider` gate the entire "set a new
   password" UI **exclusively** on having observed `PASSWORD_RECOVERY`
   (the `isRecovery` state, `recoverySession.ts`) — an invited user would
   land as an ordinary `SIGNED_IN` session and see the "link expired,
   request a new one" panel instead of a working password-set form.
4. Zero invite-acceptance route or page exists anywhere in `src/`
   (confirmed by an exhaustive case-insensitive grep for "invite" across
   the entire source tree — zero matches).
5. A known, still-open upstream issue (`supabase/supabase#45210`)
   independently confirms Supabase itself provides no first-class
   session marker distinguishing an invite/recovery session from an
   ordinary sign-in, and recommends only ad hoc application-level
   workarounds (cookies, `user_metadata`, or a dedicated table) — each
   its own security-sensitive design decision, not a drop-in fix.

Zero code was written; zero file was changed; this sub-etapa is
audit-only, confirmed by `git status` showing no tracked modification at
its conclusion.

**Explicit non-decisions, preserved for a future etapa** — deliberately
not resolved here:
- PKCE will **not** be disabled solely to make invites work — that is a
  broader authentication security-posture change, not a narrow fix, and
  is out of scope for a decision made in passing.
- `user_metadata` **cannot** be used as evidence that a session came from
  a real invite, because it is writable by the authenticated user
  themselves — it proves nothing about provenance.
- A real future fix must use genuinely server-side-controlled state
  (e.g. `app_metadata`, settable only via `service_role`/an Edge
  Function, or a dedicated database record checked server-side) — the
  exact mechanism is deliberately left undecided here; it is its own
  future architecture/security decision.
- `VITE_PUBLIC_SIGNUP_ENABLED` was **not** implemented — no env flag, no
  gating code, no test, in this or any prior etapa.

**Verdict: ETAPA 12C.2a BLOCKED / DEFERRED POST-PREMIUM, PRE-BETA.** This
blocks only the opening of any public or invite-only beta signup — it
does **not** block Moneiro Premium 1.0 development (`docs/launch-roadmap.md`
§ 9), which is orthogonal application/UI/UX work with no dependency on
Auth/signup/Supabase-plan state.

### Product owner's decision (recorded in Etapa 12C.2b)

Following 12C.1's preflight and 12C.2a's audit, the product owner decided:
Moneiro **stays on Supabase Free for now** — Supabase Pro and
`password_hibp_enabled=true` are **not** activated. Public signup **stays
closed**. The invite-only flow is **not** implemented now (superseded by
12C.2a's finding — it would need the unresolved architecture decision
above first, regardless). A public or invite-only beta will begin **only
after Moneiro Premium 1.0** (`docs/launch-roadmap.md` § 9). The
production site (`moneiro.app`/`www.moneiro.app`/`moneiro.pages.dev`)
**stays in maintenance mode** until a separate, later, explicit approval.
This blocker does **not** block Moneiro Premium 1.0 development.

**Remote/cost gates**: none for either sub-etapa or this reconciliation —
12C.1 was read-only (official pricing pages, and Supabase MCP
`list_organizations`/`list_organizations`/`list_projects`/`get_organization`,
all read-only calls, zero write); 12C.2a was a code/doc audit only, zero
repository change; this entry is documentation only.

## 5S.32 — Gate 13-b: Supabase security decisions (2026-08-22)

Gate 13-a identified two Supabase security-advisor warnings on `moneiro-dev`.
Gate 13-b records the repository decisions for those two findings only.

### `get_household_entitlements` is `SECURITY DEFINER` **by design**

The advisor reports that `public.get_household_entitlements(p_household_id
uuid)` is a `SECURITY DEFINER` function callable by the `authenticated` role
through `/rest/v1/rpc/get_household_entitlements`. That client-callable,
privileged read path is intentional in the existing repository contract.

The client reads a household's derived plan and limits without direct access to
the underlying billing tables. The function preserves that boundary: it reads
the privileged source rows, verifies the caller's household membership, and
returns the narrow entitlement result consumed by the client.

What keeps the window narrow, all of it already in place:

- `set search_path = ''` and fully-qualified relations, so no caller-controlled
  schema can shadow anything it touches;
- it takes a household id and **verifies the caller's membership of that
  household** before returning anything; a mismatch raises the repository's
  authorization error instead of returning another household's entitlements;
- its body and delegated snapshot perform reads only;
- its result contains derived plan/status/effective-date and limit fields, but
  no customer id, subscription id, payment method, or other provider identifier;
- `EXECUTE` is revoked from `PUBLIC` and `anon`; only `authenticated` holds it;
- repository pgTAP coverage asserts that `anon` cannot execute it and that an
  authenticated caller cannot read another household's entitlements.

**Therefore: accepted, documented, not escalated.** A future change that makes
this function write, or return a billing identifier, or drop the membership
check, turns it into a real finding — that is the condition to watch, not the
`SECURITY DEFINER` marker itself.

### Leaked Password Protection is deferred to Production Pro

Leaked Password Protection is disabled on `moneiro-dev` because its Supabase
organization is on the Free plan, where the feature is unavailable. The owner
decision for Gate 13-b is explicit: do not upgrade `moneiro-dev` and do not
change any remote Supabase setting.

Activation is transferred as a mandatory Gate 14-a/14-b requirement: create
the separate Production project, select Pro, and enable Leaked Password
Protection before launch. Gate 13-b is repository-only and performs none of
those remote actions.

## 5S.33 — Gate 14-a.1/a.2: Production provenance supersession (2026-08-23)

This section supersedes, without deleting or rewriting, the recent current-state
claim that a Production project still needed to be created. `moneiro-prod` has
existed since 10 August 2026 in the separate `Moneiro Production` organization;
it was created and configured during Etapa 12B.2–12B.6. It remains a
Free/Nano Production candidate and is not approved for real users.

The earlier configuration is preserved: email/password Auth with required email
confirmation, custom SMTP, Cloudflare Turnstile, four non-billing Edge Functions
(`fx-rates`, `export-household`, `account-deletion-status`, `delete-account`),
and exactly three custom secret names:

- `MONEIRO_ALLOWED_ORIGINS`;
- `MONEIRO_APP_VERSION`;
- `MONEIRO_DELETION_TOMBSTONE_SECRET`.

No secret value is recorded here. Production has no Lemon Squeezy function or
custom secret. The read-only Gate 14-a.1 audit found zero Auth users and zero
application or Storage data. Leaked Password Protection and automatic backups
are unavailable while the organization remains on Free; a Pro upgrade and
activation of the required protections remain mandatory before any real user.

Gate 14-a.1 and this Gate 14-a.2 documentation reconciliation performed no
Supabase, Auth, SMTP, Turnstile, Edge Function, secret, plan, billing, or other
remote mutation. The owner retained the existing candidate without cleaning,
deleting, or recreating it.

## 5S.34 — Gate 29: provider-free Moneiro AI boundary (2026-08-24)

Gate 29 introduces only a deterministic, repository-local explanation engine.
It has no provider SDK or dependency, reads no environment variable or secret,
makes no network or Supabase call, imports no mutation service, and exposes no
write or executable action. Its capability contract declares provider, network,
writes, financial calculations and suggestions as `none`; every answer carries
an empty actions list.

Inputs are typed outputs already produced by the audited product domains. The
engine copies them, adds source attribution and explicit uncertainty, and fails
closed without facts when a source is missing, loading, failed, offline or
incomplete. It does not parse/recalculate exact decimal money, classify an
overdue bill, combine currencies or turn an estimated debt schedule into a
guarantee. Structural tests scan the model, engine and dependency manifest for
provider/network/Supabase/environment/mutation and alternate money-calculation
primitives.

No user prompt, provider context, telemetry, remote inference, financial advice
claim, UI, database access, Production system or secret is part of Gate 29.
Gate 30 may render only the bounded preset experience over this contract; any
provider adapter remains deferred to its separately authorized later gates.

## 5S.35 — Gate 30: read-only Moneiro AI surface (2026-08-25)

Gate 30 exposes the Gate 29 engine through exactly five preset questions at the
unflagged `/app/ai` route. The surface contains no free-form prompt, provider
choice, provider SDK, secret/config read, advice claim, executable action or
financial write control. Its live adapters reuse existing read hooks and
audited deterministic domain outputs; no second financial engine was added.

Safe-to-Spend and overdue adapters explicitly pass
`generateOccurrences: false`. They may consume an already prepared occurrence
horizon, but cannot create rows; an incomplete horizon fails closed without
facts. Missing, loading, failed, offline and incomplete sources are rendered
explicitly. Cash-flow currencies remain separate, exact values are formatted
only for display, and every answer names and links its authoritative source.

Structural tests scan the Gate 30 page, view and harness for provider, network,
Supabase-client, environment/secret and mutation primitives and for stale
placeholder flags. The dev/e2e harness uses deterministic fixtures only. No
migration, database schema, remote service, Production project/data, secret,
provider or deploy changed in this gate.

## 5S.36 — Gate 31: Settings and Help boundary (2026-08-25)

Gate 31 reorganizes existing account controls into the exact seven approved
Settings groups. It adds no new setting, entitlement, account permission,
financial write, payment behavior or remote call. `PlanSection`, export,
deletion, sign-out, profile/region updates, display mode and install behavior
retain their existing authorization and service contracts.

The Help/support card reads the verified public support address from the
existing `legalConfig`; no address or secret is duplicated in component
configuration. Terms, Privacy and Refund are links to the existing public
routes, and copy states only that each page displays its own publication
status. No legal-effectiveness assertion or duplicated legal content was
introduced. Help explicitly warns users not to email passwords, card details
or other secrets.

A failed profile query now renders only a generic localized error and retry
action. The raw query error is not exposed; pending/no-data states remain a
loader. The deterministic Settings/Help harnesses issue no Auth, Supabase,
billing or external request, and browser network guards prove the local-only
boundary.

No migration, database schema, provider, secret, remote service, Production
project/data, payment, deploy or protected path changed. The real local
CAPTCHA regression suite passed five tests; its temporary config was restored
and the local Supabase stack was stopped. Production Auth/CAPTCHA, Gate 15-b
and all remote deferrals remain unchanged.
