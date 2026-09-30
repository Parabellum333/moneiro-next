# Moneiro — Cloudflare Pages deploy & rollback runbook

Etapa 12A.1 built the dormant, local-only foundation this runbook
documents: `.github/workflows/cloudflare-pages.yml`, guarded and
`workflow_dispatch`-only, plus `scripts/ci/guardDeployConfig.mjs` (the
runtime configuration guard) and their structural test coverage
(`scripts/ci/cloudflarePagesWorkflow.test.ts`,
`scripts/ci/guardDeployConfig.test.ts`). **As of Etapa 12A.1, none of the
steps below have been executed** — no Cloudflare project/account exists,
no secret or variable this workflow reads has ever been set, and the
workflow itself has zero runs. See `docs/security.md` § 5S.25 for the
security posture of the dormant workflow itself, and
`docs/launch-roadmap.md` Decision log #8 for the hosting decision this
runbook implements.

Every numbered step below that touches anything outside this repository
is marked **REQUIRES FRESH EXPLICIT APPROVAL** — matching this project's
standing rule that no prior approval carries forward to a later step,
even within the same etapa. This runbook documents the sequence; it does
not itself authorize any step in it.

## 0. Decision this runbook implements

**Cloudflare Pages Free + Cloudflare DNS Free, Direct Upload via GitHub
Actions** (Decision log #8, DECIDED in Etapa 12A.1 — see
`docs/launch-roadmap.md` § 6). The domain (`moneiro.app`) stays at its
current registrar; nameserver delegation to Cloudflare is its own later
step (§ 5 below), not implied by the hosting decision itself.

## 1. Local preparation (done in Etapa 12A.1, this repository only)

- [x] `.github/workflows/cloudflare-pages.yml` — dormant, `workflow_dispatch`-only,
      four sequential guards (confirmation phrase, branch, SHA, required
      configuration) before any deploy step.
- [x] `scripts/ci/guardDeployConfig.mjs` — fails closed on missing,
      localhost-shaped, or placeholder-shaped required values; unit-tested
      with synthetic data only.
- [x] Structural test coverage integrated into `npm run test:scripts`.
- [x] This runbook and the accompanying documentation entries.
- [ ] Nothing remote has been touched. No Cloudflare authentication has
      ever occurred from this environment.

## 1a. Current state — Etapa 12A.3 reconciliation (docs-only, read-only, 2026-08-11)

The checklist above reflects Etapa 12A.1 only. Since then, Etapa
12A.2a/12A.2b (retroactively documented in `docs/security.md` § 5S.26,
now corrected — see its own correction paragraph) configured real GitHub
Environment secrets/variables, and a **pre-existing** Cloudflare Pages
project was confirmed via a read-only dashboard audit. This section
records that confirmed state; it does not itself authorize any of the
remaining steps below, and no remote action was taken to produce it.

- **§ 2 (create the project) is already satisfied, but not as written**:
  exactly one Cloudflare Pages project exists in the account, named
  **`moneiro`** (not a name chosen by following this runbook — the
  original Etapa 12A.2a report recorded `moneiro-web`, an inventory/
  naming error corrected in `docs/security.md` § 5S.26). It is Direct
  Upload, has four historical successful production deployments (most
  recent: a "maintenance mode" build), and already has `moneiro.app` /
  `www.moneiro.app` attached as **Active**, SSL-enabled custom domains —
  so § 5 (attach the domain) is also already satisfied on this project,
  though not through this runbook's own sequence, and not proven to
  correspond to a deploy of this repository's code (its most recent
  deployments predate or coincide with this repository's first commit,
  2026-07-22).
- **§ 3 (GitHub Environment) is partially satisfied**: both secrets
  (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) exist, and the
  variables `CLOUDFLARE_PAGES_PROJECT_NAME` (confirmed `moneiro`),
  `VITE_CAPTCHA_ENABLED` (`true`), and `VITE_TURNSTILE_SITE_KEY` are all
  set. Gate 13-b corrected a stale statement here: `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_PUBLISHABLE_KEY` are also present in the `production` GitHub
  Environment. This was verified by a read-only, name-only listing; their
  values were not read and are not asserted here. `VITE_SENTRY_ENABLED`/
  `VITE_SENTRY_DSN` are correctly still unset, per this runbook's own § 7 gate.
- **No code change needed to target `moneiro`**: `cloudflare-pages.yml`'s
  deploy step and the config guard both read `CLOUDFLARE_PAGES_PROJECT_NAME`
  from the GitHub variable at run time, not a hardcoded name.
- This reconciliation is docs-only and read-only: no project was created,
  no domain was (re)attached, no secret/variable was set, and the
  workflow was not dispatched.

## 2. Create the Cloudflare Pages project — **REQUIRES FRESH EXPLICIT APPROVAL**

Manual, in the Cloudflare dashboard (not automated by this repository):

1. Create/confirm the Cloudflare account and the Pages project (Free
   plan) — record the **project name** (this becomes the
   `CLOUDFLARE_PAGES_PROJECT_NAME` repository variable, § 3) and the
   **account ID** (this becomes the `CLOUDFLARE_ACCOUNT_ID` secret).
2. Create an API token scoped narrowly to **Cloudflare Pages — Edit**
   only (never a Global API Key, never broader account-level edit) —
   this becomes the `CLOUDFLARE_API_TOKEN` secret.
3. Do not attach a custom domain yet (§ 6) — the first deploys should
   land on the project's own `*.pages.dev` subdomain so the guarded
   workflow can be proven working before any public DNS is involved.

## 3. Configure the GitHub Environment and its secrets/variables — **REQUIRES FRESH EXPLICIT APPROVAL**

In this repository's GitHub settings (Settings → Environments →
`production` — the same name `cloudflare-pages.yml` already references):

**Environment secrets** (genuinely sensitive):
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

**Environment or repository variables** (not secret — every one of these
is already documented as safe to expose in a browser bundle, in
`.env.example`/`src/lib/env.ts`; they are configured as GitHub
*variables*, not secrets, precisely because of that):
- `CLOUDFLARE_PAGES_PROJECT_NAME`
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- Receipt scanning needs no environment variable: Gate 26 made the real
  on-device Documents flow a built-in destination. No photo/OCR payload or
  provider credential is configured here.
- `VITE_CAPTCHA_ENABLED` / `VITE_TURNSTILE_SITE_KEY` (the guard requires
  the site key if the flag is `true`)
- `VITE_SENTRY_ENABLED` / `VITE_SENTRY_DSN` — **leave `VITE_SENTRY_ENABLED`
  unset/`false` until § 7 below is separately approved.** Setting it
  `true` here without also updating `public/_headers`' CSP `connect-src`
  (§ 7) does not "activate" anything by itself, but ships a monitoring
  SDK that can never successfully reach Sentry — an inert, wasted bundle
  cost, not a security issue, but pointless before § 7.

**Also configure at this step** (recommended, not enforced by this
repository's own tooling): a required-reviewers protection rule on the
`production` environment, so a `workflow_dispatch` run pauses for a
second human's approval before the deploy job starts. This repository's
workflow file only *references* the `production` environment name — it
does not and cannot configure protection rules from within the YAML.

## 4. First deploy — **REQUIRES FRESH EXPLICIT APPROVAL**

Etapa 12A.6a (`docs/security.md` § 5S.29) added an explicit `target`
input — `preview` or `production` — to `cloudflare-pages.yml`, each
requiring its own distinct confirmation phrase and resolving to its own
explicit `--branch` (never the wrangler default, whose omitted-flag
behavior Cloudflare's own command reference does not specify). **A
`preview` run is the strongly recommended first real deploy**: it builds
and publishes the exact same real production-equivalent config (§ 3's
variables) but lands on an isolated `prelaunch-validation` branch/preview
subdomain — never `moneiro.app`, `www.moneiro.app`, or the bare
`moneiro.pages.dev` (Cloudflare Pages' own documented behavior: "Any
custom domains, as well as your `<project>.pages.dev` site, will not be
affected by preview deployments"). Proving the real build/deploy pipeline
end-to-end this way, before ever selecting `production`, is the whole
point of this etapa.

**Neither target opens public signup.** F-03 (leaked-password protection)
and Supabase Pro activation (Decision log #6, `docs/launch-roadmap.md`
§ 6) remain open and are entirely independent of hosting — a successful
deploy, preview or production, changes nothing about that gate. Public
signup must stay closed (invite-only, or otherwise access-restricted at
the application/Supabase Auth level) until that decision log entry is
separately resolved and approved.

### 4a. Preview deploy (recommended first real deploy) — **EXECUTED (Etapa 12A.6b), VERIFIED (Etapa 12A.6c)**

Run `31549063804` (branch `master`, `target: preview`, `sha:
53d5c5eb06953ca747396b9fd6cce34e40509faf`) completed successfully — the
only dispatch this workflow has ever had. Steps 7 and 8 below were both
independently confirmed, read-only, in a separate local session (Etapa
12A.6c, after a prior cloud-hosted attempt was blocked only by that
container's own network egress restriction, unrelated to Cloudflare or
this application): the preview URLs serve a real, correctly-configured
Moneiro build, and `moneiro.app`/`www.moneiro.app`/`moneiro.pages.dev`
were unaffected. Full detail: `docs/security.md` §§ 5S.30/5S.31,
`docs/launch-roadmap.md` § 7's Etapa 12A.6b/12A.6c entries. The
procedure below is kept as-written for any future preview redeploy.

1. Confirm `master`'s current HEAD is the exact commit intended for
   deploy (`git rev-parse HEAD` locally, or the commit shown at the top
   of GitHub's branch view).
2. Actions → `Cloudflare Pages (guarded, manual-only)` → **Run workflow**,
   branch `master`.
3. `target`: select `preview`.
4. `confirm`: type the exact preview confirmation phrase the workflow
   expects (see the `confirm` input's own description in
   `cloudflare-pages.yml` — not reproduced here so this file never
   silently drifts out of sync with the workflow's own literal string;
   read it directly from the workflow's `Run workflow` form). It is
   different from the production phrase — using the wrong one for the
   selected `target` refuses the run.
5. `sha`: paste the exact commit SHA from step 1. A mismatch refuses the
   run before checkout even happens.
6. If a `production` environment reviewer gate exists (§ 3), approve it.
7. Watch the run. On success, Cloudflare Pages' own deployment record
   (the run log, or the project's Deployments tab —
   `docs/security.md` § 5S.26) shows the preview URL: a
   `prelaunch-validation.moneiro.pages.dev` alias or a per-deployment
   hash URL, never a custom domain. **Verify manually**: the app loads at
   that preview URL, no console errors, and (if Sentry was left disabled
   per § 3) zero network requests to any `sentry.io`-matching host on
   normal page load — the same check already proven locally in Etapa
   11B.2 (`docs/security.md` § 5S.23), now reconfirmed against the real
   deployed artifact.
8. **Confirm separately, in writing**, that `moneiro.app`,
   `www.moneiro.app`, and the bare `moneiro.pages.dev` are unaffected
   (still serving exactly what they served before this run) — this is
   the entire safety property this etapa exists to prove, so verify it
   explicitly rather than assuming it from the workflow's success alone.

### 4b. Production deploy — its own separate, later, explicit approval

Not implied by a successful preview run, however clean. When separately
approved:

1. Same as § 4a step 1 (confirm the intended commit).
2. Same as § 4a step 2 (Run workflow, branch `master`).
3. `target`: select `production`.
4. `confirm`: type the exact **production** confirmation phrase — the
   original, unchanged phrase this workflow has used since Etapa 12A.1,
   distinct from preview's (see `cloudflare-pages.yml`'s `confirm` input
   description).
5. Same as § 4a step 5 (sha).
6. Same as § 4a step 6 (reviewer gate, if any).
7. Watch the run. On success, the project's real domains
   (`moneiro.app`/`www.moneiro.app`/`moneiro.pages.dev`) serve the new
   build. **Verify manually**, same checks as § 4a step 7, against the
   real domain this time — plus re-confirm F-03/Supabase Pro's status
   before announcing or advertising the URL anywhere public, since a
   production deploy by itself still does not open signup.

## 5. Attach the domain — **REQUIRES FRESH EXPLICIT APPROVAL**

1. In the Cloudflare Pages project settings, add the custom domain
   `moneiro.app` (and `www.moneiro.app` if wanted).
2. Cloudflare provides the DNS records to create. At this point the
   domain still resolves via its current registrar/DNS — nothing public
   changes yet.

## 6. Change DNS (nameserver delegation to Cloudflare) — **REQUIRES FRESH EXPLICIT APPROVAL**

The highest-blast-radius step in this whole sequence — it moves
authoritative DNS for `moneiro.app` to Cloudflare, affecting email routing
and every other DNS-dependent service, not just the web app.

1. Confirm every existing DNS record at the current registrar first
   (MX/email, any other subdomains, TTLs) and recreate them in Cloudflare
   DNS *before* switching nameservers — a missed MX record silently
   breaks `moneiro@moneiro.app` mail delivery.
2. Update the nameservers at the domain registrar to Cloudflare's
   assigned pair.
3. Propagation can take up to 24-48 hours; do not assume it is instant.
4. Verify: `moneiro.app` resolves through Cloudflare (`dig`/`whois`
   confirm Cloudflare nameservers), the Pages deployment serves over the
   real domain, and email still delivers.

## 7. Sentry production activation — **REQUIRES FRESH EXPLICIT APPROVAL, SEPARATE FROM THE ABOVE**

Not part of the Cloudflare hosting decision at all — its own gate,
explicitly deferred by Decision log #7 (`docs/launch-roadmap.md` § 6) and
`docs/security.md` § 5S.23/§ 5S.24:

1. Update `public/_headers`' CSP `connect-src` to allow the real Sentry
   ingest host once the exact host/region is known (guessing it now would
   either be wrong or need re-verification anyway).
2. Set `VITE_SENTRY_ENABLED=true` and the real `VITE_SENTRY_DSN` as GitHub
   Environment variables (§ 3).
3. Re-deploy (§ 4's sequence again) and verify in the real production
   environment — never a synthetic/test event this time, since the
   redaction pipeline was already proven end-to-end in Etapa 11B.2.

## 8. Rollback drill — **REQUIRES FRESH EXPLICIT APPROVAL TO EXECUTE FOR REAL, AT LEAST ONCE, PER ETAPA 12'S OWN ACCEPTANCE CRITERION**

Cloudflare Pages rollback has **no officially documented, stable Wrangler
CLI or REST API command** as of this etapa's research (only
`wrangler pages deploy`/`deployment list`/`dev`/`download config` are
documented; `wrangler rollback` is a Workers-only command, not Pages).
Rollback is **dashboard-only**, by design — this runbook deliberately does
not ship a rollback script that would have to guess at an unstable or
undocumented interface. Automating this remains an explicit future gate,
not attempted here.

**Rollback procedure:**

1. **Identify the target deployment.** Cloudflare Pages → the project →
   Deployments tab → the full list of prior deployments, each tied to a
   commit SHA and timestamp.
2. **Verify it is a real, successful production deployment** — check its
   status is a completed success, not a failed/canceled build, and that
   its commit SHA is one this team recognizes and intends to revert to.
3. **Confirm textually, separately from the identification step above** —
   whoever performs the rollback states, in writing (a PR comment, an
   incident channel message, or equivalent), which deployment they are
   about to roll back to and why, before clicking anything. This is a
   deliberate, human, out-of-band confirmation — this repository's own
   tooling cannot enforce a dashboard action.
4. **Execute**: the deployment's three-dot menu → "Rollback to this
   deployment." Cloudflare's own documentation describes this as
   near-instant (every file is already stored at the edge; a rollback
   repoints traffic, it does not rebuild or re-upload anything).
5. **Validate post-rollback**: reload the live site, confirm the expected
   (older) build is served, confirm no console/network errors, and
   confirm the app's core paths (sign-in, Today, one financial page)
   behave as expected for that build.
6. **Abandon-and-recover criteria**: if the rollback target itself turns
   out broken (discovered only after rolling back to it), do not attempt
   a second rollback under time pressure — stop, reassess with the same
   textual-confirmation discipline as step 3, and prefer rolling forward
   to a known-good newer commit via a fresh guarded deploy (§ 4) over
   repeatedly rolling backward through untested history.

**This drill must be executed for real, at least once, before real user
traffic** — Etapa 12's own acceptance criterion
(`docs/launch-roadmap.md`'s Etapa 12 entry: "rollback plan tested at
least once before real user traffic"). Executing it is its own separate,
explicit approval, not implied by building this runbook.

## 9. Public launch — **REQUIRES FRESH EXPLICIT APPROVAL, AND DEPENDS ON GATES OUTSIDE THIS RUNBOOK**

Not covered by this runbook in detail — see `docs/launch-roadmap.md`'s
Etapa 12 entry and the Etapa 12 preflight audit (this etapa's own prior
turn) for the full prerequisite list: F-03/Supabase Pro activation, legal
review of `/privacy`/`/terms`/`/refund` plus a real effective date, Lemon
Squeezy Live Mode activation (Decision log #9) and its external retest
checklist, and the PWA real-device install verification. This runbook
only owns the hosting/deploy/rollback mechanics (§§ 1-8).
