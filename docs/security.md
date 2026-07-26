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
