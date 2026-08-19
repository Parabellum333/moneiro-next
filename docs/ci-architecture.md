# Moneiro — secure CI/CD: audit and architecture

**Status (updated by Etapa 10B, § 8): `.github/workflows/*.yml` now
exists and every command in it has been run and passed LOCALLY. Nothing
in this repository has ever been pushed to GitHub — no real GitHub
Actions run has ever executed any of this. Do not read this as "CI:
verified on GitHub" anywhere in this document; it is not, and cannot be
from this environment. § 8 states exactly what "implemented locally"
does and does not mean.**

## 0. Scope of this etapa

Audit the full existing local test/build surface, build a CI-specific
threat model, and define a binding, minimal workflow architecture —
before any `.github/workflows/` file is written, before any GitHub
repository setting is touched, and before any dependency is installed or
updated. Zero code/config change; zero remote/GitHub API/deploy contact.
Mirrors exactly how Etapa 9A preceded 9B/9C: architecture and evidence
first, implementation only after this document exists to implement
against.

## 1. Technical inventory (from a full audit of this repository)

### 1.1 Existing CI — none

No `.github/` directory exists anywhere in this repository (confirmed by
direct listing at the repo root). No `.github/dependabot.yml`, no
`.github/workflows/*.yml`, no CODEOWNERS, no issue/PR templates. `git
remote -v` returns nothing — **this local clone has no GitHub remote
configured at all**, which means the actual GitHub hosting tier
(public/private), Actions availability, billing plan, and any existing
branch-protection configuration cannot be confirmed from this
environment. This is the central open item in § 6 — this document does
not invent an answer to it.

### 1.2 `package.json` — every script, classified

| Script | Command | Needs Docker | Needs a browser | Needs a secret | Needs a remote service |
|---|---|---|---|---|---|
| `dev` | `vite` | no | no | no | no |
| `build` | `tsc -b && vite build` | no | no | no (placeholder `VITE_SUPABASE_*` suffice — § 1.8) | no |
| `preview` | `vite preview` | no | no | no | no |
| `lint` | `eslint .` | no | no | no | no |
| `format` / `format:check` | `prettier` | no | no | no | no |
| `typecheck` | `tsc -b --noEmit` | no | no | no | no |
| `test` | `vitest run` | no | no | no | no |
| `test:watch` | `vitest` | no | no | no | no |
| `test:security:auth-boundary` | `vitest run --config vitest.security.config.ts` | **yes** | no | no (local-only) | no |
| `test:security:captcha-remote-boundary` | `vitest run --config vitest.security.captcha-remote.config.ts` | no | no | **yes — real `.env.local` + explicit opt-in** | **yes — real `moneiro-dev` + real Cloudflare Turnstile** |
| `test:security:fx-edge-local` / `fx-concurrency` / `fx-mock-gate` | `vitest run --config vitest.security.fx.config.ts …` | **yes** | no | no (local-only) | no |
| `test:security:billing-concurrency` / `webhook-edge-local` / `checkout-portal-edge-local` | `vitest run --config vitest.security.billing.config.ts …` | **yes** | no | no (local-only) | no |
| `test:security:export-edge-local` / `delete-account-edge-local` | `vitest run --config vitest.security.data.config.ts …` | **yes** | no | no (local-only) | no |
| `test:scripts` | `vitest run --config vitest.scripts.config.ts` | no (spawns real child processes, not Docker) | no | no | no |
| `test:e2e` | `playwright test` (main `playwright.config.ts`) | no | **yes** | no (placeholder `VITE_SUPABASE_*`) | no |
| `test:e2e:captcha` | `playwright test --config playwright.captcha.config.ts` | no | **yes** | no (fake Turnstile key, script stubbed — never contacts Cloudflare) | no |
| `test:e2e:captcha-local` | `node scripts/run-captcha-local-e2e.mjs` | **yes** | **yes** | no (local-only) | no |
| `test:e2e:dev-auth` | `node scripts/run-dev-auth-e2e.mjs` (`npm run dev`, not a build) | **yes** (correction, made while building Etapa 10B — `scripts/run-dev-auth-e2e.mjs` genuinely starts/patches a real local Supabase stack and reads Mailpit; the original 10A pass at this table mis-marked it "no") | **yes** | no | no |
| `test:e2e:account-deletion-local` | `node scripts/run-account-deletion-local-e2e.mjs` | **yes** | **yes** | no (local-only, synthetic secret) | no |
| *(no npm script)* pgTAP | `npx supabase test db` (`supabase/tests/*.test.sql`, 20 files) | **yes** | no | no | no |

`test:security:captcha-remote-boundary` is the **only** script anywhere
in this repository that can reach a real remote origin
(`api.pwnedpasswords.com`-style real Cloudflare Turnstile validation and
the real `moneiro-dev` Supabase project) — and it structurally refuses to
run without both a populated `.env.local` pointing at that real project
*and* an explicit `ALLOW_MONEIRO_DEV_REMOTE_CAPTCHA_TEST=true` opt-in
(verified directly in `security-tests-remote/captchaRemoteBoundary.test.ts`
— it `throw`s before any request if either is missing). No CI
recommendation in this document ever references it.

### 1.3 Node/npm — no pinned version in-repo

No `.nvmrc`, no `"engines"` field in `package.json`. This machine has
Node `v26.5.0` / npm `11.17.0`; the actual CI runner's default Node
version is unconfirmed without a real `.github/workflows/` run.
`package-lock.json` is `lockfileVersion: 3` (npm ≥ 7 compatible).
`npm ci --dry-run` (read-only, no mutation — confirmed before running)
succeeds cleanly and additionally surfaces a real, worth-documenting
fact: two packages carry `postinstall` lifecycle scripts —
`esbuild@0.25.12` (fetches its own platform binary; required for `vite
build` to function at all) and `tesseract.js@7.0.0` (an
`opencollective-postinstall || true` funding-message script, harmless by
its own fallback). Both are pre-existing, required, and already reviewed
— not a new gap introduced by this etapa. `npm ci` (never `npm install`)
is the correct CI primitive: it fails closed if `package-lock.json` and
`package.json` ever drift out of sync.

### 1.4 ESLint / TypeScript / Vitest / Vite / Playwright configuration

- **ESLint** (`eslint.config.js`): flat config, ignores `dist`,
  `playwright-report*`, `test-results`, `coverage`,
  `supabase/functions` (Deno, linted separately by Deno itself — out of
  this repo's ESLint scope entirely), `supabase/.temp/**` (a gitignored
  runtime artifact `supabase start` writes). `supabase/migrations`,
  `supabase/functions`, and `supabase/tests` (pgTAP) are explicitly
  **not** ignored from being *tracked*, only `supabase/functions` is
  excluded from *this* linter (it has its own Deno-native tooling).
- **TypeScript**: a 3-project composite build (`tsconfig.json` →
  `tsconfig.app.json` + `tsconfig.node.json`), driven by `tsc -b`
  (incremental, `.tsbuildinfo`-cached). `npm run typecheck` is
  `--noEmit`; `npm run build`'s own `tsc -b` (no `--noEmit`) additionally
  type-checks test files under `src/` as part of the same project
  (confirmed empirically during Etapa 9C — a type error in a `.test.ts`
  file failed a real `npm run build`, not just `npm run typecheck`,
  because both share the same `tsconfig.app.json` project reference).
- **Vitest**: the *default* config lives inside `vite.config.ts`'s own
  `test:` block (`environment: 'jsdom'`, `setupFiles:
  ['./src/test/setup.ts']`, `include: ['src/**/*.{test,spec}.{ts,tsx}']`)
  — this is exactly `npm test`'s scope: 170 files / 1853 tests as of
  this etapa, fully offline, fully mocked, zero Docker, zero browser,
  zero secret. Six **separate** Vitest configs
  (`vitest.security*.config.ts`, `vitest.scripts.config.ts`) exist
  specifically so the Docker/process-spawning suites can never
  accidentally join that default run — each one's own doc comment states
  this explicitly, independently, as the reason it exists.
- **Vite** (`vite.config.ts`): the `vite-plugin-pwa` build (Etapa 9B/9C)
  — unrelated to CI directly, but its own generated `dist/sw.js` and
  `dist/_headers` are exactly what a "PWA/static security" CI check (§ 4,
  job A) would inspect, reusing `src/features/pwa/pwaBuild.test.ts`'s
  own already-existing assertions (already part of `npm test`, so no new
  CI-specific PWA check needs to be invented).
- **Playwright** — five separate config files, each its own isolated
  `webServer`/port/test-directory, already exist:
  - `playwright.config.ts` (main, `testDir: ./e2e`, ports 4173, 6
    viewport projects) — `npm run build && npm run preview`, placeholder
    Supabase env, **already contains `forbidOnly: !!process.env.CI` and
    `retries: process.env.CI ? 2 : 0`** — this repo's own test authors
    already anticipated CI usage in this exact file, before any CI
    existed. A genuinely reassuring, pre-existing signal for 10B.
  - `playwright.captcha.config.ts` (`testDir: ./e2e-captcha`, port
    4174) — same CI-aware pattern, fake Turnstile key, Cloudflare's
    script is stubbed in-test, never actually contacted.
  - `playwright.captcha-local.config.ts` / `playwright.account-deletion-local.config.ts`
    — paired with their own `scripts/run-*-local-e2e.mjs` orchestrators
    (§ 1.5), Docker-dependent.
  - `playwright.dev-auth.config.ts` — the one config that runs against
    `npm run dev` (a live Vite dev server), not a production build; port
    5183; exercises `/dev/*` harness routes.

### 1.5 The local Docker orchestrator scripts

`scripts/run-captcha-local-e2e.mjs` and
`scripts/run-account-deletion-local-e2e.mjs` are substantial (each
100+ lines), already-hardened orchestrators: they confirm Docker/the
Supabase CLI are available, start/patch a real local Supabase stack
(`supabase functions serve`, temporary `supabase/config.toml` patches
with guaranteed restore), run a real Playwright suite against it, and
**guarantee** cleanup via an `async` `finally` plus SIGINT/SIGTERM
handlers plus a 20-minute unref'd watchdog of last resort (Etapa
7C.2c.1's own documented incident and fix — a real prior bug where an
un-killed grandchild process left the orchestrator hanging for hours,
root-caused and fixed). `scripts/lib/processTree.mjs` already branches
explicitly on `process.platform === 'win32'` (`taskkill /t` on Windows;
`process.kill(-pid, signal)` process-group kill on POSIX) — **already
cross-platform-aware**, though it has never actually been executed on
Linux (no CI has ever run it — confirmed by § 1.1). This is a real,
open, unverified assumption a first Linux CI run of job C would need to
prove, not a documented fact.

### 1.6 pgTAP (`supabase/tests/`)

20 `.test.sql` files (RLS isolation, billing entitlements, webhook
idempotency, debt/receipt/reconciliation domain rules, FX rate-limit
atomicity, and more), run via `npx supabase test db` — never wrapped in
an `npm` script today. `docs/security.md`/`docs/launch-roadmap.md`
history shows this suite growing from 25 to 468+ assertions across the
project's life, always run against a freshly `db reset --local`'d
Postgres. Requires Docker + the Supabase CLI (fetched transparently via
`npx supabase`, confirmed — `npx supabase --version` succeeds with no
global install, meaning a clean CI runner would download the CLI binary
on first use unless that download path is cached).

### 1.7 `supabase/config.toml`

Local-development configuration only (ports 54321-54327 range, local
Postgres/GoTrue/Storage/Realtime). `[auth.captcha]` ships
**commented-out** by default — captcha is OFF unless a script explicitly
and temporarily patches it in (§ 1.5), always with a guaranteed restore.
Nothing in this file references a real remote project ID, real secret,
or real domain.

### 1.8 Environment variables and secrets

`.env.example` documents exactly two variables the client bundle reads
at build time: `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` —
both explicitly documented as "safe to expose in a browser bundle" (the
publishable key is public by design; this is not a secret). `src/lib/env.ts`
degrades gracefully (`supabaseConfig: null`, `isSupabaseConfigured:
false`) when they're unset — the app does not crash, a `ConfigGate`
component handles the unconfigured state. **`npm run build`,
`npm run lint`, `npm run typecheck`, and `npm test` all already
succeed with placeholder, non-real values** — proven directly by
`playwright.config.ts`'s own `webServer.env` block, which has fed
`VITE_SUPABASE_URL: 'https://placeholder.supabase.co'` /
`VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_placeholder_not_a_real_key'`
into a real `npm run build` throughout Etapa 9B/9C's own testing,
successfully, every time. **No real secret is required for the fast
PR-gate surface at all.** `.env.local` (this developer's own real,
`git`-ignored dev-project credentials) is confirmed ignored
(`git check-ignore -v .env.local` → matched by `.gitignore`'s `*.local`
rule) and — critically for CI specifically — a clean CI checkout clones
from git and therefore **never contains it in the first place**, a
structurally stronger guarantee than "don't commit it," since there is
nothing to accidentally commit from a CI runner's own filesystem.

### 1.9 Generated / ignored artifacts

`.gitignore` already covers `dist`, `coverage`, `.vite`/`.cache`/`.eslintcache`,
`playwright-report*`, `playwright-report-*`, `blob-report`,
`test-results`, `playwright/.cache`, `playwright/.auth`, `.vitest`,
`screenshots`, `.env`/`.env.*` (with the `.example` files explicitly
un-ignored), and the one-off `supabase/config.toml.5s3b-backup` safety
net. Nothing here needs a new ignore rule for CI — the existing list
already matches what a CI run would produce locally in its own
ephemeral checkout.

### 1.10 `docs/launch-roadmap.md` / `docs/security.md` — existing CI scope

`docs/launch-roadmap.md`'s own pre-existing "Etapa 10 — CI pipeline"
entry (written before this audit) already scoped: lint/typecheck/unit
tests + the already-defined security-suite scripts, on every PR;
deploy automation explicitly out-of-scope (Etapa 12); and already
flagged, in its own words, "confirm the repo's actual GitHub
hosting/plan before assuming zero cost" as a remote/cost gate — the
exact same open item this audit independently re-discovers in § 1.1.
`docs/security.md` has no prior CI-specific entry; § 6 below adds the
first one (5S.14), explicitly not `CLOSED`.

### 1.11 `npm audit` — current status (read-only, re-confirmed this etapa)

Unchanged from Etapa 9C's own closing state: `npm audit`'s own
package-level metadata reports 4 packages flagged (1 moderate, 3 high) —
`brace-expansion` (via `eslint`/`typescript-eslint`, not
`vite-plugin-pwa`'s copy, which resolves outside the vulnerable range),
`postcss`, `react-router`, `react-router-dom` — all pre-existing
direct/transitive dependencies, none introduced by this etapa (which
installs nothing). **Terminology reconciled precisely in Etapa 10B.1**
(docs/security.md § 5S.16): those 4 flagged packages correspond to
exactly 4 DISTINCT REAL advisories (GHSA-mh99-v99m-4gvg,
GHSA-rgw5-rvv9-x895, GHSA-fxqj-rqcc-2cmp, GHSA-qwww-vcr4-c8h2) —
`react-router-dom` inherits its flag from depending on `react-router`,
contributing no advisory of its own. `scripts/security/npm-audit-baseline.json`
(§ 6 below) tracks a still-finer, 6-entry granularity — one entry per npm
`source` id, since `brace-expansion`'s first 2 advisories each split into
2 npm-internal records (one per affected semver range) — deliberately
finer than "4", never coarser, so a new range split on an already-known
advisory is still caught as a real change (docs/security.md § 5S.16 /
scripts/security/auditBaselineDiff.mjs's own doc comment explain why).
§ 4/§ 6 below define the CI-time policy for this
class of finding going forward.

## 2. Classification of every check (§ 5's own 7 categories)

| # | Check | 1. every PR | 2. master-only | 3. Docker | 4. browser | 5. secret | 6. remote | 7. never-automate |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| 1 | `git diff --check` | ✅ | | | | | | |
| 2 | `npm run lint` | ✅ | | | | | | |
| 3 | `npm run typecheck` | ✅ | | | | | | |
| 4 | `npm test` (170 files/1853 tests) | ✅ | | | | | | |
| 5 | `npm run build` | ✅ | | | | | | |
| 6 | `npm audit` (read-only) | ✅ | | | | | (registry only) | |
| 7 | `e2e/pwa.spec.ts` + main `e2e/` suite | ✅* | | | ✅ | | | |
| 8 | `test:e2e:captcha` (`e2e-captcha/`) | ✅* | | | ✅ | | | |
| 9 | `test:e2e:dev-auth` | | | ✅ | ✅ | | | |
| 10 | `test:security:auth-boundary` | | | ✅ | | | | |
| 11 | `test:security:fx-*` (3 scripts) | | | ✅ | | | | |
| 12 | `test:security:billing-*` (3 scripts) | | | ✅ | | | | |
| 13 | `test:security:export/delete-account-edge-local` | | | ✅ | | | | |
| 14 | pgTAP (`npx supabase test db`, 20 files) | | | ✅ | | | | |
| 15 | `test:e2e:captcha-local` | | | ✅ | ✅ | | | |
| 16 | `test:e2e:account-deletion-local` | | | ✅ | ✅ | | | |
| 17 | `test:security:captcha-remote-boundary` | | | | | ✅ | ✅ | **✅ — never in CI** |

\* Technically "safe for every PR" (needs no secret, no Docker), but
still resource/time-heavier than the lint/typecheck/test/build gate —
§ 4 recommends its own job, not folded into the fast gate, so a
lint/typo fix isn't blocked on a multi-minute browser run. Rows 10–16
are all candidates for a single, explicitly slower, explicitly
opt-in-triggered Docker job (§ 4 job C) — **not** one gate per script;
row 17 is excluded from every workflow, permanently, by design. Row 9
(`test:e2e:dev-auth`) is Docker **and** browser dependent (a correction
made while building Etapa 10B, § 8) — like rows 15/16, it needs both a
local Supabase stack and a real browser layered on top, and is
deliberately excluded from every 10B workflow this etapa, not folded
into job C's own checklist either (§ 8).

## 3. Threat model

Each risk: the control this architecture commits to, and the concrete
test/review step that proves the control holds.

| # | Risk | Control | Proof |
|---|---|---|---|
| 1 | Fork PR reaches repo secrets | `pull_request` trigger (never `pull_request_target`) for every job that runs untrusted code; jobs A/B need zero secrets by design (§ 1.8) | Grep every workflow YAML for `secrets.` — must be empty for jobs A/B |
| 2 | Command/script injection via untrusted PR title/branch/body interpolated into `run:` | Never interpolate `github.event.pull_request.*` directly into a `run:` shell string; route through `env:` first if ever needed | Review checklist before merging any workflow change; no such interpolation exists in the § 4 design |
| 3 | Cache poisoning across PRs | `actions/cache`/`setup-node`'s built-in cache keyed strictly off `hashFiles('package-lock.json')` + runner OS — never off branch name or PR content | Workflow review of the cache key expression |
| 4 | Artifact poisoning (a later automated step trusts an uploaded artifact's content) | No workflow in this design downloads and executes a previously-uploaded artifact from another run; artifacts are upload-only, for human inspection | Architectural absence — no `workflow_run` + artifact-download pattern exists anywhere in § 4 |
| 5 | Secret/token leaked in logs | Jobs A/B reference no secret at all; the Docker job (C), if ever implemented, only ever touches local/synthetic values (matching this repo's own existing `runSupabaseSilently`'s "prints no secret, token, or full `supabase status` output" discipline) | No `secrets.*` context appears in A/B; C's local orchestrator scripts already never print one, reused as-is |
| 6 | Over-broad `GITHUB_TOKEN` permissions | Explicit top-level `permissions: contents: read` in every workflow file; no job needs `pull-requests: write`/`issues: write`/`contents: write` | `permissions:` block present and minimal in every workflow — reviewed at merge |
| 7 | Unpinned third-party GitHub Actions | Every `uses:` pinned to a full 40-character commit SHA (`actions/checkout@<sha> # v4.x.x`), never a mutable tag | Grep every `uses:` line for a 40-hex-char SHA before merge |
| 8 | npm/Playwright supply chain | `npm ci` only (never `npm install`/`update`), lockfile-pinned; Playwright browsers via `npx playwright install --with-deps chromium` (Microsoft-published, version-pinned by `@playwright/test` in the lockfile) | `npm ci` fails closed on any lockfile drift — already proven locally |
| 9 | npm lifecycle (`postinstall`) scripts | `esbuild`/`tesseract.js` postinstalls accepted as known-required, already-reviewed (§ 1.3) — never blanket `--ignore-scripts` (would break the build) | `npm ci && npm run build` succeeds — already proven locally this etapa |
| 10 | Redundant/racing concurrent runs | `concurrency: { group: '${{ github.workflow }}-${{ github.ref }}', cancel-in-progress: true }` on every workflow | Config review — a new push cancels the prior in-flight run for the same ref |
| 11 | Docker containers left running | GitHub-hosted runners are ephemeral VMs destroyed after the job regardless (structurally bounded already); still, an `if: always()` teardown step (`supabase stop`) as defense-in-depth, mirroring this repo's own existing local `finally`-guaranteed cleanup | `if: always()` step present in job C's design; `timeout-minutes` set as a hard external bound |
| 12 | Sensitive fixtures/data in artifacts | Every existing test fixture is already synthetic/`@example.test` (a standing project-wide rule, not new); artifacts uploaded only `if: failure()` | Pre-existing suites' own doc comments already assert this; no change needed |
| 13 | Accidental `.env`/`dist`/trace upload | Artifact `path:` values explicit and narrow (`playwright-report/`, `test-results/`) — never a wildcard; `.env.local` cannot exist in a CI checkout at all (§ 1.8) | Workflow review of exact `path:` values |
| 14 | Accidental real-Supabase contact | `test:security:captcha-remote-boundary` referenced in **zero** workflow files, permanently; the suite's own code-level refusal (§ 1.2) is a second, independent backstop | Grep any workflow YAML for `captcha-remote`/`ALLOW_MONEIRO_DEV_REMOTE_CAPTCHA_TEST` — must always return nothing |
| 15 | Accidental deploy | No `deploy`/hosting-provider/`wrangler`/`supabase db push`/`supabase functions deploy` command exists in any job this document recommends (Etapa 12's own separate scope) | Architectural absence, confirmed by review |
| 16 | Windows/Linux + LF/CRLF differences | Jobs A/B (lint/typecheck/test/build/e2e) are pure Node-based and already platform-agnostic; job C's orchestrator scripts are already `process.platform`-branching (§ 1.5) but **never actually run on Linux yet** — an open, unverified assumption, not a resolved fact | A first job-C CI run must be treated as a real test of this assumption, not assumed to just work |
| 17 | Timeouts / orphaned processes | Every job gets an explicit `timeout-minutes`; GitHub-hosted runners are destroyed after the job either way, so a hang cannot leak into a later run the way a local dev machine's could | `timeout-minutes` present on every job in § 4 |
| 18 | Unwanted Dependabot/auto-updates | No `.github/dependabot.yml` created in 10A or recommended as default in 10B — a deliberate, separate, explicitly human-approved decision if ever wanted (§ 6) | No such file exists; none proposed here |
| 19 | Artifact/log retention cost creep | Explicit `retention-days: 7` (or shorter) on every `upload-artifact` step; artifacts uploaded only on failure | Workflow review of `retention-days` values |

## 4. Recommended architecture for Etapa 10B

**This section is the original 10A design.** Etapa 10B implemented it —
see § 8 for what changed during implementation (the `test:e2e:dev-auth`
classification correction, the real job-C timing data, the exact verified
action pins) and for the local-vs-GitHub-verified distinction. Left
unedited below except where noted, as the historical record of the
design this was implemented against.

### A. `ci.yml` — the fast PR/push gate

- **Trigger**: `pull_request` (any branch → any branch) + `push` on
  `master`.
- **Runner**: `ubuntu-latest` (Linux; matches every check's own
  platform-agnostic nature, § 1.4/§ 1.9 — cheapest, fastest GitHub-hosted
  option; no reason to prefer Windows for this job).
- **`timeout-minutes`**: 10 (current local wall-clock for lint + typecheck
  + `npm test` + `npm run build` combined is well under 2 minutes on this
  machine; 10 gives real headroom for a slower/cold CI runner without
  masking a real hang).
- **`permissions`**: `contents: read` — nothing else.
- **`concurrency`**: `{ group: 'ci-${{ github.ref }}', cancel-in-progress: true }`.
- **Cache**: `actions/setup-node`'s built-in `cache: 'npm'`, keyed off
  `package-lock.json`.
- **Steps** (exact commands, in order):
  1. `actions/checkout` (pinned SHA)
  2. `actions/setup-node` (pinned SHA), `node-version` pinned explicitly
     (§ 6 — the exact version is an open decision, not invented here)
  3. `npm ci`
  4. `git diff --check` (catches whitespace errors in tracked files —
     cheap, already used throughout this project's own local workflow)
  5. `npm run lint`
  6. `npm run typecheck`
  7. `npm test` (already includes `src/features/pwa/pwaBuild.test.ts`'s
     own real-build PWA/security assertions — no separate "PWA/static
     security" step needs inventing, it already runs inside `npm test`)
  8. `npm run build`
  9. `npm audit --audit-level=high` **read-only reporting step, `continue-on-error: true` with a separate pass/fail based on a documented pre-existing-findings allowlist (§ 4.D)** — never `--fix`, never blocks a PR on the 4 already-known, already-triaged real advisories (6 entries at the baseline's own tracking granularity — § 1.11), but is structured so a genuinely **new** high/critical is visible and can be made blocking once the baseline is codified (§ 6, decision 2).
- **Artifacts**: none (nothing here fails in a way that needs a trace —
  lint/typecheck/test/build failures are already fully legible in the
  job's own log output).
- **Skip conditions**: none — this is the one job that should never be
  skippable, matching `docs/launch-roadmap.md`'s own pre-existing
  acceptance criterion ("a PR with a failing test/lint/typecheck is
  blocked").
- **Fork PR behavior**: runs identically — needs no secret, so a fork
  contributor's PR is checked exactly the same as an internal one.
- **Rationale**: this is the entire safe-for-every-PR surface from § 2,
  row-for-row — nothing here needs Docker, a browser, or a secret, so
  there is no reason to ever gate it behind anything.

### B. `e2e.yml` — Playwright, its own job

- **Trigger**: same as A (`pull_request` + `push` on `master`) —
  § 2 already establishes this needs no secret, so there's no reason to
  restrict it to master-only; § 6 flags whether the team wants it on
  every PR (slower feedback, more minutes) or master-only as an open
  cost/policy decision, not a technical one.
- **Runner**: `ubuntu-latest`.
- **`timeout-minutes`**: 20 (a full `npm run build && npm run preview`
  cold-start plus the real `e2e/` suite across 6 viewport projects ran
  ~50-60s locally for `pwa.spec.ts` alone this etapa; the full 19-spec-file
  suite is proportionally larger — 20 minutes gives real headroom without
  masking a hang).
- **`permissions`**: `contents: read`.
- **`concurrency`**: `{ group: 'e2e-${{ github.ref }}', cancel-in-progress: true }`.
- **Cache**: npm cache (as A) **plus** Playwright's own browser-binary
  cache (`~/.cache/ms-playwright`, keyed off `@playwright/test`'s
  resolved version in the lockfile) — avoids re-downloading Chromium on
  every run.

#### Gate 9b-c-c — the main suite is sharded across two runners

The paragraph above is the design as first built: one job, both suites, one
`timeout-minutes: 20`. That budget was real headroom until it wasn't.

At `39dc017` the main suite collected **2232** tests (1788 at `679b0cb`, whose
run finished in 17m 19s with the tests themselves taking 14.3m). The job hit the
20-minute cap and GitHub killed it — the run is recorded as `cancelled`, and the
log shows **no failing test**, only the dot reporter still going.

**What changed, and what deliberately did not.**

- `e2e.yml`'s `playwright` job is now a two-value matrix (`shard: [1, 2]`) with
  `fail-fast: false` and `max-parallel: 2`, running
  `npx playwright test --shard=${{ matrix.shard }}/2`. Two runners, half the
  wall clock each.
- **`timeout-minutes: 20` is unchanged**, on every job. The fix buys time from
  runners, not from the cap.
- **The worker count is unchanged.** Nothing passes `--workers` and
  `playwright.config.ts` sets none, so it stays Playwright's own default,
  `ceil(cpus / 2)` — 1 on GitHub's 2-core `ubuntu-latest`, exactly what the
  `39dc017` log reported. Parallelism inside a runner is where flakiness lives;
  this fix does not go there.
- **Playwright decides the split.** The workflow names no spec file and no
  project, so a spec added later is distributed automatically rather than
  landing outside the sharding rule.
- **The CAPTCHA-stub suite moved to its own job** so it runs exactly once. Left
  as a step in the matrixed job it would have run twice — doubled minutes, and
  two builds racing for port 4174. It takes no `needs:`: its own config builds
  separately on 4174, so waiting would only lengthen the critical path.
- **Artifact names carry the shard**
  (`playwright-report-main-shard-${{ matrix.shard }}`,
  `playwright-report-captcha`). Two jobs uploading one artifact name is an error
  in `upload-artifact` v4, and a shared name would make a failing shard's report
  unidentifiable anyway.

**Coverage is provably identical, not merely claimed.** Compared by stable
identity — project + file + full title, never by count alone:

| | tests |
| --- | --- |
| unsharded | 2232 (2232 unique identities) |
| shard 1/2 | 1116 |
| shard 2/2 | 1116 |
| union | 2232 — equal to the unsharded set |
| intersection | 0 |
| missing / duplicated | 0 / 0 |

All six viewport projects stay represented (`--shard=1/2` drew
desktop-1440/desktop-1366/tablet-768, `--shard=2/2` the three phone projects),
and the 372 `reconciliation-experience.spec.ts` tests that triggered the
overflow are all still run.

**The trade-off, stated plainly.** Two runners repeat the same setup — checkout,
`npm ci`, Chromium install, and the `webServer`'s own `npm run build` — so total
runner MINUTES go up (roughly one extra setup-and-build, ~3-4 minutes) even
though wall-clock time per shard roughly halves. The gain is that the suite fits
its budget again and a red shard is isolated to its own job. Raising
`timeout-minutes` instead would have been cheaper in minutes and worse in every
other way: it hides the growth trend rather than absorbing it.

`scripts/ci/e2eShardContract.test.ts` is the guard: exactly two shards,
`fail-fast: false`, `max-parallel: 2`, the cap still 20, no `--workers`
override, no `--grep`/`--project`/spec-name filter, all six projects still
declared, and the CAPTCHA suite invoked from exactly one place. (The shard
COUNT in this paragraph is superseded by Gate 9b-d-c below; everything else
still holds.)

#### Gate 9b-d-c — two shards became three

Two shards held for exactly one gate. At `64af9d3` the per-account ledger added
246 tests, taking the main suite to **2532**, and **shard 1/2 was killed at
20m16s** — again with no failing test in the log — while shard 2/2 finished in
15m10s and the CAPTCHA job in 1m37s.

**The split was even by COUNT and uneven by COST.** Playwright divides tests,
not minutes. With two shards it had put `desktop-1440`, `desktop-1366` and
`tablet-768` in shard 1 and the three phone projects in shard 2. The desktop
and tablet projects are where a 100-row ledger renders in full and where every
row is measured for clipping, overflow and collisions; the phone projects skip
the desktop-gated tests entirely. 1266 tests each, and a five-minute gap
between them.

**Three shards, not four.** Three brings the longest shard back to roughly two
thirds of its previous time, which restores real margin under the cap, for the
cost of ONE extra runner. Four would shave a little more off an already-safe
number and cost a second extra setup — checkout, `npm ci`, Chromium install and
the `webServer`'s own build, repeated again. Three is the smallest change that
solves the problem.

**Unchanged, deliberately:** `timeout-minutes: 20` on every job; no `--workers`
anywhere and none in `playwright.config.ts`, so the count stays Playwright's
`ceil(cpus / 2)` default — 1 on GitHub's 2-core runner; every project, every
spec and every test; the CAPTCHA suite as its own job with no `needs:`, running
exactly once; per-shard artifact names.

**Coverage is identical, proved by identity** — project + file + full test
title, never by count:

| | tests |
| --- | --- |
| unsharded | 2532 (2532 unique identities) |
| shard 1/3 | 844 |
| shard 2/3 | 844 |
| shard 3/3 | 844 |
| union | 2532 — equal to the unsharded set |
| pairwise intersections | 0 / 0 / 0 |
| missing · duplicated | 0 · 0 |

Every product suite survives the re-split intact: account-ledger 246,
reconciliation-experience 372, statements-experience 414, money-experience 168,
today-dashboard 138, accessibility 396, pwa 60 — each summing exactly across
the three shards. All six viewport projects stay represented (1/3 →
desktop-1440 + desktop-1366; 2/3 → phone-430 + tablet-768; 3/3 → phone-320 +
phone-390). The CAPTCHA suite appears in **none** of them: it has its own
config, its own port and its own job.

**Runner minutes.** Three runners repeat the same setup, so total minutes rise
by roughly one more setup-and-build (~3-4 minutes) on top of the two-shard
cost. Wall clock is what improves, and the suite fits its budget again. Raising
`timeout-minutes` would have been cheaper in minutes and would have deferred
the same problem to the next gate that adds tests — which is precisely what
happened between Gate 9b-c-c and this one, and why the cap is not the lever.

**Playwright still does the splitting.** The workflow names no spec and no
project; a spec name appears only inside a step TITLE, never anywhere that
could select tests. A spec added tomorrow is distributed automatically.

`scripts/ci/e2eShardContract.test.ts` was widened accordingly, and now also
asserts that the `--shard` denominator matches the size of the matrix (a matrix
of three running `--shard=N/2` would silently drop a third of the suite), that
the CAPTCHA job carries no matrix and no `needs:`, and that the ledger specs
were not excluded to buy time.

#### Gate 9b-e-c1 — the browsers come from a pinned image, not from `apt`

Sharding fixed the capacity problem. It could not fix the next one, because the
next one was never about test time.

**Two consecutive incidents, same step.** `npx playwright install --with-deps
chromium` runs `apt-get` to fetch Chromium's system libraries. It stalled:

| Run | What stalled | For how long | Tests reached |
| --- | --- | --- | --- |
| `32256776411` attempt 1 | the CAPTCHA job | 18m 51s | none — killed at the cap |
| `32269573326` | shard 1/3, shard 3/3 **and** CAPTCHA | ~19m 45s each | none — all three killed |

In the second run shard 2/3 got through the same step in ~3 minutes and then
passed **754 tests in 8.5m**, and the whole run contained **zero failing
tests**. The bottleneck is the package mirror, not Chromium, not the suite, and
not the sharding.

**The fix is to stop installing what we can inherit.** Every job now runs inside
the official image:

```yaml
container:
  image: mcr.microsoft.com/playwright:v1.61.1-noble
  options: --ipc=host
```

It ships the browsers at `/ms-playwright` — and sets
`PLAYWRIGHT_BROWSERS_PATH` to that path itself — together with every system
library they need. So both the installer step and the browser cache that fed it
are **removed** from both jobs. `--ipc=host` is Playwright's own documented
recommendation: Chromium can exhaust the default 64MB `/dev/shm` and crash. It
is safe here because the only code these containers run is this repository's.

**The version match is the contract.** The tag is pinned to the EXACT
`@playwright/test` version resolved in `package-lock.json` — **1.61.1** — never
`latest`, never a range. A browser built for a different Playwright than the
project resolves is the one regression this change must not introduce. The
resolved manifest digest at the time of writing is
`sha256:cf0daee9b994042e011bc29f20cdff1a9f682a039b43fcd738f7d8a9d3bcd9d6`
(amd64; the arm64 sibling is `sha256:824f1a78…`).

**Upgrade policy: the image tag and `package-lock.json` move together, in the
same commit, or not at all.** `scripts/ci/e2eShardContract.test.ts` reads the
version out of the lockfile and asserts the tag equals
`mcr.microsoft.com/playwright:v<version>-noble`, so a dependency bump that
forgets the workflow fails the structural test rather than CI.

**Proved locally before it was committed**, in the same pinned image: Chromium
launched for real (149.0.7827.55) with no `apt` and no `playwright install`;
`npm ci` succeeded; the suite listed **2688** tests and the shards **896 /
896 / 896**, matching the host exactly; a representative slice of each shard
passed (23 / 24 / 23); the a11y ledger scans passed (14); and the CAPTCHA suite
passed **28/28**. The webServer built and served inside the container for both
the main and the CAPTCHA bundles.

**Unchanged, deliberately:** `timeout-minutes: 20` on every job, the three-shard
matrix, `max-parallel: 3`, `fail-fast: false`, `--shard=N/3`, no `--workers`,
CAPTCHA as its own job with no `needs:`, distinct artifact names, checkout,
`setup-node` (Node 22, npm cache) and `npm ci`. No retry, no sleep, no shell
timeout was added to paper over the stall.

**Trade-off.** Each runner now pulls a ~900MB image instead of running `apt`.
That cost is paid on every job, but it is a registry pull rather than a package
manager negotiating with a mirror — the failure mode that cost two runs. It
also makes the browser runtime reproducible: every job, every shard, every
CAPTCHA run is the same image. The real runner-minute comparison can only be
made from the first green run under this workflow, and is recorded there rather
than estimated here.

- **Steps**:
  1. checkout, setup-node, `npm ci` (as A)
  2. `npx playwright install --with-deps chromium` (Chromium only — this
     repo's own configs already use `devices['Desktop Chrome']`
     exclusively; no Firefox/WebKit install needed)
  3. `npx playwright test` (the main `playwright.config.ts` — this
     already covers `e2e/pwa.spec.ts` and every other `e2e/**` spec; its
     own `webServer` already builds+previews with placeholder Supabase
     env, so no secret is ever needed)
- **Artifacts**: `playwright-report/` and `test-results/`, **`if:
  failure()` only**, `retention-days: 7`.
- **Skip conditions**: none proposed by default, but § 6 flags this as
  an open cost/policy choice (every-PR vs. master-only).
- **Fork PR behavior**: identical to A — no secret needed.
- **Rationale**: kept separate from A so a one-line lint fix isn't
  blocked behind a multi-minute browser run, and so a real e2e flake
  never blocks the fast, high-signal gate.

### C. `supabase-local.yml` — Docker/pgTAP/Edge-HTTP-local (its own job, likely NOT on every PR)

- **Trigger**: **not** every PR by default — § 6 flags this explicitly
  as a decision, not a default this document sets. The safest default
  recommendation (not yet implemented) is `workflow_dispatch`
  (manual-trigger) plus `push` on `master` only — this suite is
  materially slower and heavier (Docker stack startup, multiple
  container-backed suites, a real `db reset --local`) than A/B, and its
  local orchestrator scripts (§ 1.5) have never run on Linux before, so
  a first automated run deserves to be an explicit, watched event, not a
  silent gate on every fork PR.
- **Runner**: `ubuntu-latest` (GitHub-hosted runners include Docker
  Engine; `supabase start`'s own container stack is Docker-Compose-based
  and does not need a self-hosted runner).
- **`timeout-minutes`**: 30 (generous — covers Supabase CLI
  download/cache miss, `supabase start`'s multi-container boot, pgTAP
  (20 files), the 4 local-Supabase-backed Vitest security configs, and
  the two full Docker+Playwright orchestrator scripts; § 6 flags that
  the exact figure should be recalibrated after a real first run, not
  assumed accurate here).
- **`permissions`**: `contents: read`.
- **`concurrency`**: `{ group: 'supabase-local-${{ github.ref }}', cancel-in-progress: true }`.
- **Cache**: the Supabase CLI's own downloaded binary (`npx supabase`,
  § 1.6) — cacheable by its resolved version, avoiding a fresh download
  every run.
- **Steps** (design-level, not exact — a real first run will surface
  adjustments):
  1. checkout, setup-node, `npm ci`
  2. `npx supabase start` (Docker stack up)
  3. `npx supabase test db` (pgTAP, § 1.6)
  4. `npm run test:security:auth-boundary`
  5. `npm run test:security:fx-edge-local` / `fx-concurrency` /
     `fx-mock-gate`
  6. `npm run test:security:billing-concurrency` / `webhook-edge-local` /
     `checkout-portal-edge-local`
  7. `npm run test:security:export-edge-local` / `delete-account-edge-local`
  8. **NOT included**: `test:e2e:captcha-local` /
     `test:e2e:account-deletion-local` — these two additionally need a
     real browser layered on top of Docker (§ 2, rows 15-16); § 6 flags
     whether they belong in this same job (simplest, but slowest) or a
     4th, even-more-isolated job, as an open design choice rather than
     resolved here.
  9. `if: always()`: `npx supabase stop --no-backup` (explicit teardown,
     defense-in-depth per threat #11 — the runner is destroyed
     regardless, but an explicit signal is cheap and matches this
     repo's own existing local discipline)
- **Artifacts**: pgTAP/Vitest output is already legible in job logs;
  **no** artifact upload needed unless a future run shows otherwise.
- **Skip conditions**: `workflow_dispatch` (manual) is itself the
  primary "skip by default" mechanism in this recommendation.
- **Fork PR behavior**: if this job is ever wired to `pull_request` at
  all (§ 6), it must **never** be `pull_request_target` — it needs no
  secret (§ 1.2, every one of these suites is local-only), so a plain
  `pull_request` trigger stays safe even from a fork; the real reason to
  keep it off the default fork-PR path is cost/time, not security.
- **Rationale**: isolates the one class of check that is both
  meaningfully slower and carries a genuinely unverified
  Linux-portability assumption (§ 3, threat #16) from the fast, safe,
  always-on gates.

### D. Security/dependency checks — folded into A, not a separate job

- `npm audit --audit-level=high`, read-only, **never** `--fix`, runs as
  step 9 of job A (§ 4.A) rather than its own workflow — it's fast
  (network call to the public registry only, no secret) and there's no
  reason to pay a second job's fixed overhead for it.
- **Pre-existing-findings policy** (§ 6, decision 2, not yet codified):
  the 4 current findings (§ 1.11) are known/triaged/unrelated to this
  project's own code. The safest starting posture is a documented
  allowlist (by advisory ID) checked into the repo, so `npm audit`'s own
  exit code can go from "always non-blocking" to "blocking on anything
  NOT in the allowlist" — this distinguishes "a new finding appeared"
  (should fail the PR) from "the same 4 pre-existing real advisories are
  still there" (should not re-fail every PR forever for a fact already
  known). Implemented in 10B as `scripts/security/checkNpmAuditBaseline.mjs`,
  keyed at a still-finer, 6-entry (package, npm-source-id) granularity
  than "4 advisories" — deliberately, never a weaker check (§ 1.11).
  Not implemented in 10A; the mechanism is designed here, not built.
- **Secret scanning**: GitHub's own built-in secret-scanning (a
  repository *setting*, not a workflow file) is the right mechanism if
  available on the repo's actual plan (§ 6, decision 1) — this document
  does not recommend adding a third-party secret-scanning action/service
  that would mean sending this repo's code to a new external vendor;
  that would itself be a new remote-service/data-sharing decision
  requiring its own explicit approval, out of scope for a *secure-by-default*
  baseline.
- **Action pinning**: every `uses:` in every one of A/B/C, pinned to a
  full commit SHA (§ 3, threat #7) — stated once here as the binding
  rule for all three, not repeated per-job.
- **`permissions: contents: read`**: stated once here as the binding
  default for every workflow in this document — no job needs anything
  broader.

## 5. What this document deliberately does not do

- It does not create `.github/workflows/*.yml` — Etapa 10B's own scope.
- It does not touch any GitHub repository setting (branch protection,
  Actions permissions, secret configuration, Dependabot) — none of
  those are reachable or confirmable from this environment (§ 1.1).
- It does not add, remove, or update any dependency.
- It does not modify application code, SQL, Edge Functions, or any
  existing test.
- It does not claim CI is implemented, tested, or `CLOSED` anywhere in
  this document or in `docs/security.md`'s own entry format.

## 6. Decisions and stop conditions

### Implementable in 10B without cost or secrets

Jobs A (`ci.yml`) and B (`e2e.yml`) exactly as designed in § 4 — both
need zero GitHub repository configuration beyond the workflow files
themselves existing, and zero secrets, confirmed by § 1.8/§ 2.

### Requires GitHub repository settings (not confirmable from here)

- Branch protection requiring job A's (and optionally B's) checks to
  pass before merge — an admin action on the actual GitHub repository,
  not something a workflow file can self-enforce.
- Whether GitHub Actions is even enabled for this repository, and the
  org/repo-level default `GITHUB_TOKEN` permissions (some orgs default
  to read-write) — every workflow in § 4 sets `permissions: contents:
  read` explicitly regardless, but the *ambient* default still matters
  for anything this document hasn't anticipated.
- GitHub's built-in secret-scanning availability (§ 4.D) depends on the
  actual plan/visibility.

### Requires the user's decision

**CI ARCHITECTURE DECISION REQUIRED**

1. **Confirm this repository's actual GitHub hosting** — is it already
   pushed to GitHub, and is it public or private? *(Recommended: confirm
   before 10B starts — this single fact determines Actions cost
   (public repos get unlimited free minutes; private repos have a
   limited free tier then billing), the real fork-PR threat surface
   (irrelevant with no external contributors on a private repo), and
   whether GitHub's built-in secret-scanning is available on the plan.
   No CI file should be written against an assumption here.)*
2. **Job B (`e2e.yml`) trigger scope** — every PR (slower feedback,
   more Actions minutes, catches a UI regression before merge) or
   master-only/manual (cheaper, faster PR turnaround, regression caught
   one step later)?
3. **Job C (`supabase-local.yml`) — build it in 10B at all, or defer
   it?** Given its Linux-portability is genuinely unverified (§ 3,
   threat #16) and its own runtime cost is the highest of any job here,
   a phased approach (ship A+B first, add C only after a first manual
   `workflow_dispatch` run is watched and confirmed) is lower-risk than
   shipping all three simultaneously.

### Deferred to Etapa 12

Any deploy workflow, Supabase migration/Edge Function deploy step, Lemon
Squeezy Live Mode activation, DNS/hosting setup — all already explicitly
out-of-scope for Etapa 10 per `docs/launch-roadmap.md`'s own pre-existing
entry (§ 1.10), reconfirmed here.

**Update, Etapa 12A.1**: a deploy workflow now exists —
`.github/workflows/cloudflare-pages.yml` — but stays inside this
document's own binding policy in every way that matters: `workflow_dispatch`
only (§ 8's own rule below, "Docker/Supabase workflow triggers only on
workflow_dispatch," extended in spirit to this file too, even though it
carries no Docker/Supabase content at all), `contents: read` permissions
only, every action pinned to an immutable SHA, zero DNS/Supabase deploy/
Lemon Squeezy content, and it has never actually run. See § "Action
pinning" below for this workflow's own pin, and `docs/launch-roadmap.md`
Etapa 12A.1 / `docs/security.md` § 5S.25 for the full detail.

### Never automate

- `test:security:captcha-remote-boundary` in any CI workflow, ever
  (§ 3, threat #14).
- `npm audit fix` / `npm update` / any dependency-mutating command in
  CI.
- A `.github/dependabot.yml` with auto-merge — if dependency-update
  automation is ever wanted, it is its own deliberate, separately
  human-approved decision (matching this project's standing rule that
  no prior approval carries forward automatically), never a default
  this document sets.
- `pull_request_target` for any job that checks out and runs untrusted
  fork PR code with secrets attached.

## 7. Acceptance criteria for Etapa 10A (this etapa)

- [x] Full inventory of every npm script, Vitest/Playwright config, and
      Docker/browser/secret/remote dependency, classified into the 7
      required categories (§ 1, § 2).
- [x] A complete threat model (19 items) with a stated control and a
      proving test/review step for each (§ 3).
- [x] An evidence-based recommended architecture for 4 job groups (§ 4),
      designed but not created.
- [x] Explicit separation of what's implementable without a human
      decision vs. what requires one (§ 6), with the required decision
      points enumerated (max 3, first is the recommendation).
- [x] No `.github/workflows/` file created; no dependency installed;
      no GitHub/Supabase/Lemon Squeezy remote contact made.
- [ ] **Not in scope for 10A, intentionally**: any workflow YAML file,
      any GitHub repository setting change, any dependency change — all
      deferred to 10B, gated on § 6's decisions.

## 8. Etapa 10B — implemented locally

**Approved decisions** (see § 6's own 3 options): (1) the GitHub
repository will be private; (2) Playwright (job B) runs on every PR and
on push to `master`; (3) the Docker/Supabase job (C) is implemented now,
but with `workflow_dispatch` only — no automatic trigger until a first
real GitHub run is watched and confirmed.

### What exists now

`.github/workflows/ci.yml`, `e2e.yml`, `supabase-local.yml` — all three
designed in § 4, all three implemented exactly as scoped, with one
correction (below) and real, measured timing data replacing the § 4
estimates.

### A real classification error, found and fixed while implementing

§ 1.2/§ 2's own table (written in 10A) mis-marked `test:e2e:dev-auth` as
Docker-free. Reading `scripts/run-dev-auth-e2e.mjs` directly while
deciding what belongs in `e2e.yml` showed it genuinely starts and
patches a real local Supabase stack (same pattern as
`run-captcha-local-e2e.mjs`/`run-account-deletion-local-e2e.mjs`) — it
is Docker **and** browser dependent, like rows 15/16, not like rows
7/8. Both tables above are corrected in place, not silently left wrong.
Consequence: `test:e2e:dev-auth` is excluded from `e2e.yml` (which only
runs the two genuinely Docker-free suites — the main `e2e/` suite and
the CAPTCHA-stub suite) and was not added to `supabase-local.yml`
either (it wasn't in 10A's own job-C checklist, and folding in a third
Docker+browser combo suite without a fresh, explicit decision would be
exactly the kind of silent scope creep this project's own standing
rules warn against). `test:e2e:captcha-local`,
`test:e2e:account-deletion-local`, and now `test:e2e:dev-auth` all stay
a deliberately open, un-automated gap — not a mistake, a documented
choice.

### Action pinning — exactly how each SHA was verified

Every third-party action (`actions/checkout`, `actions/setup-node`,
`actions/cache`, `actions/upload-artifact`) was pinned by: (1) a public,
unauthenticated `git ls-remote --tags --refs` against the official
`github.com/actions/<name>` repository to find the latest tag on the
well-established `v4` line; (2) a `git fetch --depth 1` of that exact
commit SHA plus `git show` to confirm a real, dated, legitimate commit
(not a guess) — every one of the four checked out as a genuine release
commit, several with dates confirming the `v4` line is still actively
maintained (receiving backports) even after newer major versions exist
upstream. No SHA in any workflow file was typed from memory without
this verification — one early draft accidentally used an unverified
`actions/cache` SHA before this discipline was applied consistently;
it was caught and re-verified before being committed (a real,
happened-in-this-session near-miss, not a hypothetical one).

**A deliberate, explained choice**: `actions/checkout`,
`actions/setup-node`, `actions/cache`, and `actions/upload-artifact` all
have real major versions well beyond `v4` (some up to `v7`) as of this
etapa. Every pin here stays on the latest `v4.x.x` release on each
action's own well-established line — not the newest major — because
this document's author has no verified, reliable knowledge of what
changed in those newer majors (they postdate this document's own
training-time knowledge), and pinning to an unfamiliar major without
being able to reason correctly about its behavior would be exactly the
kind of unverified guess § "action pinning" itself warns against. `v4`
lines were independently confirmed still-maintained (real backport
commits shortly before the newer majors shipped), not abandoned.

**Etapa 12A.1 addition — `cloudflare/wrangler-action`**: verified the
same way — a public, unauthenticated `git ls-remote --tags --refs`
against `github.com/cloudflare/wrangler-action` found `v4.0.0` (commit
`ebbaa1584979971c8614a24965b4405ff95890e0`) as, currently, the *only*
release on the `v4` line (the floating `v4` tag resolves to the identical
commit) — official current guidance recommends this action over the
deprecated `cloudflare/pages-action`. A `git fetch --depth 1` of that
exact SHA plus `git show` confirmed a real, dated commit (2026-05-12),
not a guess. `wranglerVersion: '4.120.0'` (the Wrangler `npm` package's
own current published version at verification time, confirmed via
`npm view wrangler version`) is passed as an exact string input to the
action — a version *input*, not a `uses:` ref, so it is not itself a
commit pin, but it is equally never `latest` or a floating range, per
this etapa's own explicit requirement.

### Real local validation — what was run, and the results

**Job A (`ci.yml`), every command run locally in the same order:**
`npm ci` (after a real Windows-specific hiccup — see below), `git diff
--check`, `npm run lint`, `npm run typecheck`, `npm test` (170 files /
1853 tests), `npm run build` (86 precache entries, unchanged),
`npm run test:security:audit-baseline` (6 pre-existing findings, 0 new,
0 escalated), `npm run test:scripts` (94 tests, including the new
structural workflow tests). All green.

**A real Windows-specific incident, root-caused during this etapa's own
validation**: the very first attempt to run the new
`scripts/ci/workflowSecurity.test.ts` hung for over a minute — a
genuine ReDoS in an early draft's block-extraction regexes (nested
quantifiers of the shape `(?:[ \t]+.*\n?)*`, which catastrophically
backtrack once a match fails to align at a block's end against real,
multi-hundred-line file content). Rewritten to split on a literal,
fixed-indentation step marker instead (no nested quantifiers) — fixed,
and the fix is explained in the test file's own header comment so it
isn't reintroduced. The stuck process was then killed via `TaskStop`,
but — a second, related finding — that only killed the immediate shell
wrapper, not the real `vitest`/Node process tree underneath it (the
exact class of bug `scripts/lib/processTree.mjs`/`terminateChild` was
originally built to solve for this project's own local orchestrators).
The orphaned process tree held a Windows file lock on
`node_modules/@esbuild/win32-x64/esbuild.exe`, which made a later real
`npm ci` fail with `EPERM` mid-reinstall and leave `node_modules`
briefly in a broken state (`vite` itself unresolvable). Diagnosed via
`wmic process ... get CommandLine` (confirming the process was genuinely
this repo's own orphaned vitest run, not something unrelated), the
whole tree was terminated with `taskkill /PID <pid> /T /F`, and `npm ci`
was re-run to completion successfully. Documented here in full because
silently omitting it would understate a real, instructive incident: a
background tool's own cleanup can itself leave an orphaned process tree
if it doesn't kill the whole tree, not just the immediate child — the
same lesson this repo's own `scripts/run-*-e2e.mjs` orchestrators
already encoded from a prior, independent incident (Etapa 7C.2c.1).

**Job B (`e2e.yml`), the exact commands, run locally, no Claude
Browser**: `npx playwright test` (main suite, includes `e2e/pwa.spec.ts`)
— 619 passed, 5 skipped (env-gated by design), 0 failed. `npx playwright
test --config playwright.captcha.config.ts` — 28 passed, 0 failed.
Ports 4173/4174 confirmed free and no orphaned Node/Chromium process
remained after either run.

**Job C (`supabase-local.yml`) — real commands run, with an honest,
important scope limitation**: the local Supabase stack was found
**already running** (started independently, well before this etapa's
own validation work — not by any command this session issued). Starting
or stopping that stack was therefore deliberately left alone — stopping
state this session didn't create would be outside this action's own
scope, exactly the kind of destructive action on pre-existing state this
project's own standing safety rules caution against. What WAS run and
verified, against that already-running stack: `npx supabase test db`
(pgTAP — 20 files, 468 assertions, `Result: PASS`) and all 9
`test:security:*` scripts from `supabase-local.yml`, in the same order,
one at a time:

| Script | Tests | Wall-clock |
|---|---:|---:|
| `test:security:auth-boundary` | 18 | 6.2s |
| `test:security:fx-edge-local` | 5 | 71.2s |
| `test:security:fx-concurrency` | 3 | 35.6s |
| `test:security:fx-mock-gate` | 10 | 50.6s |
| `test:security:billing-concurrency` | 1 | 13.3s |
| `test:security:webhook-edge-local` | 13 | 140.4s |
| `test:security:checkout-portal-edge-local` | 19 | 140.7s |
| `test:security:export-edge-local` | 4 | 56.7s |
| `test:security:delete-account-edge-local` | 13 | 565.5s |

All 86 tests passed. Total real wall-clock for the 9 scripts alone:
~1080s (~18 minutes) — `delete-account-edge-local` (a real, deliberately
thorough multi-scenario deletion-saga suite) is by far the heaviest
single suite at ~9.4 minutes, not a fluke. **This measurement directly
falsified § 4's own `timeout-minutes: 30` estimate** — 18 minutes of
test execution alone leaves too little headroom for a cold GitHub-hosted
runner's own `npm ci` + Supabase CLI download + first-time container
image pulls on top of it. Fixed to 45 in the committed workflow, with
this real data cited directly in that file's own comment.

**What this does NOT prove**, stated as plainly as the measurement
above: this was Windows + Docker Desktop, against a stack this session
did not start or stop, so neither the real `supabase start` cold-boot
time nor the `supabase stop --no-backup` teardown step were exercised
at all this session — and most importantly, **none of this ran on
Linux, and none of this ran as a real GitHub Actions job**. The
`process.platform`-branching in `scripts/lib/processTree.mjs` (relevant
to the two still-excluded Docker+browser combo scripts, not to anything
`supabase-local.yml` itself calls) remains exactly as unverified on
Linux as § 3's own threat #16 already stated — this session's own real
Windows incident (above) is, if anything, a reminder of how easily an
unverified cross-platform assumption bites, not evidence either way for
Linux specifically.

### Local vs. GitHub-verified — the exact line

**Verified locally, this etapa**: every workflow file's syntax/logic is
internally consistent with what the underlying npm/Playwright/Supabase
commands actually do (proven by literally running those same commands
in the same order); every structural safety invariant (SHA pinning,
`permissions: contents: read`, no secrets, no `pull_request_target`, no
forbidden remote command, artifact hygiene, timeout/concurrency
presence) is proven by `scripts/ci/workflowSecurity.test.ts` (81 tests)
against the literal committed YAML files.

**NOT verified, and not claimed to be**: that GitHub Actions itself
parses and executes these exact YAML files without error (no real
workflow run has ever happened — this repository has no GitHub remote
configured at all, confirmed in Faza 1 of both 10A and 10B); the real
`ubuntu-latest` runner's exact behavior, cache hit/miss timing, or
Docker image pull time; whether the private-repo Actions minutes budget
(§ 6, decision 1) is sufficient for job C's real ~18-25 minute
footprint at whatever frequency it's eventually triggered; and, as
stated above, real Linux execution of any of this.

### npm audit — unchanged

Same reconciled numbers as § 1.11 (4 packages flagged, 4 distinct real
advisories, 6 npm-internal vulnerability-instance entries — see
docs/security.md § 5S.16 for the precise terminology fix), same
baseline (`scripts/security/npm-audit-baseline.json`) — this etapa
installs nothing.

### What remains before real GitHub verification is possible

1. The GitHub repository itself must exist (§ 6, decision 1 — private).
2. A real `git push` of this branch/these workflow files.
3. A first real run of `ci.yml`/`e2e.yml` (automatic, on the first real
   PR or push) — watched, not assumed.
4. A first real, manually-triggered `supabase-local.yml` run — watched,
   timing re-measured against a real cold `ubuntu-latest` runner, before
   any decision about giving it an automatic trigger.

None of these four steps happened this etapa — this document does not
claim otherwise anywhere above.

## 9. Etapa 10C — real GitHub verification, and the `dbQueryLocal` fix

All four items in § 8's "what remains" list above are now done: the
GitHub repository exists, `ci.yml`/`e2e.yml` have run for real on every
push since, and `supabase-local.yml` has had exactly one real,
manually-dispatched run (Etapa 10C.3, run id `31160180908`, `master` @
`ed26b2af30262945fc344106f11ea80695b70ea2`) — which failed, for a real
and now-fixed reason, not an infrastructure problem.

**Root cause (Etapa 10C.4a, confirmed byte-exact, not inferred)**:
`security-tests-fx/localSupabase.ts`'s `dbQueryLocal()` ran
`supabase db query --local -f <file> --output-format json` without
`--agent`, relying on `--agent auto` (the CLI's own default). `--agent
auto` resolves to `yes` in a shell carrying AI-agent environment markers
(e.g. `CLAUDECODE`) and to `no` in a plain shell — confirmed both
empirically (stripping those markers locally reproduces the exact CI
crash, position-for-position) and independently upstream
(supabase/cli#5762). Under `yes`, `--output-format json` wraps the
result in `{ boundary, rows, warning }`; under `no` (what GitHub
Actions' plain runner shell resolves to), it emits a bare top-level JSON
array instead. The old parser's `raw.indexOf('{')` + single `JSON.parse`
assumed the former unconditionally, so under the latter it parsed only
the first row object and choked on the array's own closing `]`.

**Fix (Etapa 10C.4b)**: `--agent no` is now passed explicitly — the
contract no longer depends on `auto`-detection or on which shell
environment markers happen to be present, proven identical across both
by direct comparison. The parser was rewritten from scratch
(`parseDbQueryRows`, `security-tests-fx/localSupabase.ts`) to validate
the result strictly: empty stdout or a recognized libpq command tag
(`DELETE 0`, `GRANT`, `ALTER TABLE`, `DO`, ... — confirmed empirically to
be `--output-format json`'s real behavior for any DML/DDL statement
without `RETURNING`, independent of `--agent`) → `[]`; otherwise the
*entire* trimmed stdout must be exactly one JSON array of plain objects,
or the call fails closed with a sanitized error (never the raw SQL,
stdout, stderr, or temp file path). The Supabase CLI itself, previously
unpinned in `package.json`/`package-lock.json` (every `npx supabase`
invocation silently resolved "latest" at call time, on both dev
machines and CI, independently), is now pinned to the exact version
diagnosed against: `supabase@2.111.0`.

**What the one real GitHub run above does and does not prove**: it
proves the previous, broken guard/parser combination genuinely fails on
a real `ubuntu-latest` runner (not a hypothetical) — `pgTAP` (468/468)
and `test:security:auth-boundary` (18/18) passed for real before the
crash, and cleanup ran correctly even after it. It does **not** yet
prove the fix in this section actually works on that same real runner —
this etapa's own validation is thorough (all 8 `dbQueryLocal`-consuming
suites plus 42 new unit/contract/integration tests, all green locally)
but is still Windows + Docker Desktop, not Linux; `--agent no` is
explicit specifically so environment shouldn't matter, and env-marker
stripping empirically confirms identical CLI output either way, but the
real Linux CLI binary itself was never exercised this etapa. **A second
real `supabase-local.yml` dispatch is required to actually confirm
this fix on GitHub, and remains explicitly un-executed pending separate
user approval** — this document does not claim the workflow is green,
only that it is now expected to be.

### Etapa 10C.5/10C.6 — the second real run, a second real bug, and the `Connection: close` fix

The second real dispatch (run id `31188150356`) confirmed the
`dbQueryLocal` fix above completely: `pgTAP` (468/468),
`test:security:auth-boundary`, and — critically — `test:security:fx-edge-local`
(the exact suite that crashed the first time) all passed. The job then
failed on a **different, unrelated** bug in
`test:security:checkout-portal-edge-local`: `TypeError: fetch failed`
→ `SocketError: other side closed` (`UND_ERR_SOCKET`), stopping the job
before `export-edge-local`/`delete-account-edge-local` ran.

**Root cause (Etapa 10C.6a, reproduced locally, not inferred)**: the
local Edge Runtime/Kong occasionally closes a pooled HTTP keep-alive
connection at the exact moment Undici's global fetch dispatcher reuses
it for the next request — a client-side race, not a server crash (the
container never restarted; every other request in the same run
succeeded). Confirmed by direct local reproduction: concurrent
garbage-token requests to `checkout-create` reproduced the identical
`UND_ERR_SOCKET` intermittently (~1%, bursty) with the default
keep-alive `fetch`, and **zero times** across hundreds of requests once
`Connection: close` was set — the same Docker image (`supabase/edge-runtime:v1.74.2`)
runs identically on Windows+Docker Desktop and `ubuntu-latest`, unlike
the CLI-binary difference behind the first bug, so this reproduction is
directly representative of the GitHub runner.

**Fix (Etapa 10C.6b)**: `Connection: 'close'` added explicitly to every
HTTP helper in the 6 local Edge-Runtime test suites
(`security-tests-billing/checkoutPortalEdgeLocal.test.ts`,
`webhookEdgeLocal.test.ts`; `security-tests-data/deleteAccountEdgeLocal.test.ts`,
`exportHouseholdEdgeLocal.test.ts`; `security-tests-fx/fxEdgeLocal.test.ts`,
`fxMockGate.test.ts` — 11 call sites total). Deliberately **not** a
retry: a closed socket never proves the server didn't already process
the request, so retrying a real mutation (checkout, portal, webhook,
delete-account) could double it — the fix only ever changes how the
TCP connection is managed, never what is sent or how a response is
interpreted. Two PostgREST-only call sites (`security-tests/authBoundary.test.ts`,
and one RPC call inside `webhookEdgeLocal.test.ts`) were deliberately
left untouched — they never touch the Edge Runtime/`functions serve` at
all, so they were never in scope. This entire change lives in
`security-tests-*/`, the local test harness — zero application code,
zero Edge Function, zero migration, zero PWA/RLS/billing logic touched.

**Validation**: all 9 local security suites green (pgTAP 468/468 plus
all `test:security:*` scripts); `checkout-portal-edge-local` specifically
run 21 consecutive times (20 scripted + 1 manual confirmation), every
run 19/19 real assertions passing, zero `UND_ERR_SOCKET`; a standalone
200-request concurrent proof (the same shape that reproduced the bug in
10C.6a) completed 200/200 clean `401`s with `Connection: close`, versus
the 5/100 failure rate observed without it. 19 new regression tests
(mocked `fetch`, no Docker needed) added across the 6 files, capturing
the actual request options each helper sends — not a source regex.

**A second, unrelated `npm audit` drift, found and deliberately not
fixed here**: mid-etapa, `nanoid` (GHSA-2v37-7h3g-55p8) and a reissued
`react-router` advisory (GHSA-qwww-vcr4-c8h2) appeared as new findings —
confirmed pure advisory-database drift (`package.json`/`package-lock.json`
are untouched by this etapa; nothing was installed or updated), the
same class of event as the `js-yaml` finding in Etapa 10C.2a. Fixing it
would require a dependency bump, explicitly out of scope for this
etapa — see `docs/security.md`'s own entry for the disposition.

**A second real `supabase-local.yml` dispatch to confirm this exact fix
on GitHub remains pending separate, explicit user approval** — nothing
in this etapa triggered a third dispatch.
