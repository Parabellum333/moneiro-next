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
