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
