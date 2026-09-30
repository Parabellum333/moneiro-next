# Moneiro gate queue

This is the only source for the next permitted action. State changes require the
active gate's authorized handoff update. Master Batch 2 opens a local-only
Product Completion track; Production launch work remains a separate blocked
track.

## Gate 14-a.3

- ID: `14-a.3`
- Title: Durable Agent Autopilot
- State: `COMPLETE`
- Autonomy: GREEN, Master Batch 1 owner authorization
- Prerequisites: Gate 14-a closed; canonical preflight clean
- Scope: install the root agent contract, adapters, handoff, queue, decisions,
  and append-only roadmap entry
- Allowed mutations: the six Phase-A paths only; literal staging, exact commit,
  normal push, CI/E2E monitoring
- Forbidden mutations: application/database/provider/remote configuration
- Stop conditions: any global YELLOW or RED condition in `AGENTS.md`
- Validation: structural contract checks plus full repository validation,
  exact-SHA CI and E2E
- Commit: `chore(agent): establish durable Moneiro autopilot`
- Verdict: complete only when commit, push, CI, and E2E are green
- Next: Gate 14-b-a

## Gate 14-b-a

- ID: `14-b-a`
- Title: Production configuration read-only audit
- State: `COMPLETE`
- Autonomy: completed read-only under Master Batch 1
- Prerequisites: Gate 14-a.3 commit/push and exact-SHA CI/E2E success
- Scope: GitHub Environment, Supabase Auth/Edge/secret-name/SMTP,
  Cloudflare, Sentry, Lemon Squeezy, and legal/product-flag inventory
- Allowed mutations: none; read-only interfaces and report only
- Forbidden mutations: every remote/configuration/secret/provider/deploy action
- Stop conditions: unexpected Production state, target mismatch, unsafe config,
  Live billing evidence, security-critical finding, or rehearsal-safety unknown
- Validation: current evidence classified READY, EXPECTED-BLOCKED-FREE,
  MISSING, TEST/DEV, UNKNOWN, or UNSAFE; zero values and zero mutation
- Commit: none during the audit
- Verdict: complete; no blocker made the isolated local rehearsal unsafe
- Next: Gate 15-a (completed)

## Gate 15-a

- ID: `15-a`
- Title: Fresh 45-migration and 38-to-45 local rehearsal
- State: `COMPLETE`
- Autonomy: completed local-only under Master Batch 1
- Prerequisites: Gate 14-b-a GREEN; Docker/Supabase isolated; clean repository
- Scope: fresh 45 apply, realistic 38-to-45 upgrade, synthetic data invariants,
  database/application validation, risk measurement, and local rollback rehearsal
- Allowed mutations: temporary local Docker/Supabase state and artifacts outside
  the repository
- Forbidden mutations: remote contact/mutation, committed migration edits,
  generated tracked changes, real data, or concurrent Playwright
- Stop conditions: any migration/prefix/schema/type/data/security/rollback
  failure, unmeasurable material risk, unexpected repo change, or remote contact
- Validation: migration count/order, pgTAP, wire, types, lint/advisors, exact
  money/RLS/functions/generated columns, EXPLAIN, rollback, full app validation
- Commit: none during rehearsal; successful results enter the Phase-D docs commit
- Verdict: GO technically for a separately owner-authorized Gate 15-b
- Next: owner decision; no Production apply is authorized

## Gate 14-b-b

- ID: `14-b-b`
- Title: Authenticated Production configuration audit
- State: `COMPLETE`
- Autonomy: owner-authorized read-only audit; Gate 14-b-b.1 owner-controlled
  CAPTCHA-secret rotation only
- Prerequisites: authenticated Cloudflare and Supabase sessions; no value
  exposure; exact Production targets; clean canonical preflight
- Scope: audit Auth/SMTP/CAPTCHA/redirect/password/secret-name state, then rotate
  only the exposed Turnstile secret through owner-performed value handling
- Allowed mutations: the owner rotated the `moneiro-prod-auth` Turnstile secret
  and replaced only the Supabase CAPTCHA-secret value; canonical documentation
  in `docs/agent-handoff.md`, `docs/gate-queue.md`,
  `docs/owner-decisions.md`, and `docs/launch-roadmap.md`
- Forbidden mutations: every other Auth/provider/secret/Edge/SQL/migration/
  billing/plan/deploy/user/data action; `moneiro-dev` remains untouched
- Stop conditions: any further value exposure, changed public site key,
  hostname/widget/Auth drift, failed save, or scope mismatch
- Validation: Cloudflare rotation audit event present; public site key,
  `moneiro.app` hostname, Managed mode, and no pre-clearance unchanged; Supabase
  CAPTCHA active with Turnstile after reload; SMTP, redirects, signup, email
  confirmation, providers, and password policy unchanged; no runtime user test
- Commit: `docs(release): close authenticated production config audit`
- Verdict: remote audit, controlled rotation, and canonical documentation
  checkpoint complete; the old key was still inside Cloudflare's automatic
  two-hour overlap window when documented, so later revocation was not claimed
  as independently observed
- Next: Gate 15-b remains `DEFERRED_UNTIL_PRO`. Sentry remains disabled, Live
  billing/external beta/public launch remain blocked, and invite-only remains
  unresolved without implementation.

## Gate 15-b

- ID: `15-b`
- Title: Seven Production migrations
- State: `AWAITING_OWNER`
- Deferral: `DEFERRED_UNTIL_PRO`
- Autonomy: RED
- Prerequisites: Gate 15-a GO; fresh proof that `moneiro-prod` is still the
  exact 38-migration prefix with zero users/application data/storage; unchanged
  maintenance/503; explicit decision whether to wait for Pro/automatic backups
  or accept Free-plan rollback limits; approved maintenance window and rollback
  procedure; exact seven-file scope; explicit owner approval
- Scope: the seven known pending Production migrations only
- Allowed mutations: none until separately authorized
- Forbidden mutations: automatic Production SQL, repair, link, push, or retry
- Stop conditions: absent owner authorization or any changed precondition
- Validation: to be defined by the owner-approved Production gate
- Commit: not authorized
- Verdict: awaiting owner
- Next: wait until the owner funds and separately authorizes Pro, automatic
  backups are available, and Leaked Password Protection is enabled. Only then
  may a fresh dedicated Gate 15-b be considered. No automatic apply, link,
  repair, or retry.

## Gates 16–19

- ID: `16–19`
- Title: Live billing, deploy, DNS, rollback/smoke tests, and launch
- State: `BLOCKED`
- Autonomy: RED / AWAITING_OWNER
- Prerequisites: legal entity/review, Pro protections, successful Production
  migration gate, provider credentials, and gate-specific owner approvals
- Scope: not authorized by Master Batch 1
- Allowed mutations: none
- Forbidden mutations: Live billing, deploy, DNS, real users/data, or launch
- Stop conditions: always stop until a dedicated owner gate exists
- Validation: gate-specific, not yet authorized
- Commit: not authorized
- Verdict: blocked/awaiting owner
- Next: owner decision

## Track A — local Product Completion (Master Batch 2)

Owner decisions `OD-019` through `OD-021` authorize every `AUTHORIZED_AUTO`
gate below. The original contract contains **25 real gates**: `20-a`, `20-b`,
then `21`–`43`. The later owner mandate preserves every historical number and
extends local completion through `79` with the collision-free sequence
`44`–`79`. Gates are executed in dependency order; a later independent GREEN
gate may proceed when an earlier gate is `AWAITING_OWNER`, but no dependency
may be skipped. The durable status/dependency/finding matrix is maintained in
`product-completion-execplan.md`.

### Validation profiles

- `V-DOC`: targeted document/contract tests, `lint`, `typecheck`, `npm test`,
  `test:scripts`, `audit-baseline`, build, bundle check, relevant Playwright,
  CAPTCHA contract, `git diff --check`.
- `V-FE`: targeted unit/component/a11y tests plus every `V-DOC` application
  check; full Playwright when route, navigation, shared state, or responsive
  behavior changes; visual capture for visual changes.
- `V-DB`: `V-FE` plus isolated Supabase local reset, migration-order check,
  pgTAP, PostgREST wire tests, deterministic generated types, DB lint/security
  checks, relevant `EXPLAIN`, and local rollback rehearsal when lifecycle or
  high-volume data changes.
- During the owner-authorized local-completion period, every Track A gate
  requires literal staging, one distinct local commit, stopped local services,
  zero repository artifacts, and its complete local validation profile. GitHub
  CI/E2E is accumulated for `FINAL-REMOTE-VALIDATION`; the permitted interim
  classification is `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`, never remote-green.

### Plan v2 amendments — OD-022 (signed 2026-09-29, N-0)

Execution of Gates 33–79 follows `docs/product-completion-plan-v2.md` in 7
phases with owner checkpoints `C-1`–`C-5`; the next phase needs a green
checkpoint. Gate numbers, scopes and Production prohibitions are unchanged.
Gate 22 keeps its historical `LOCAL_COMPLETE_REMOTE_VALIDATION_DEFERRED`
record (no history rewrite); all verdicts going forward use
`LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`.

- Tiered-B validation (replaces per-gate full profiles): targeted unit/
  component tests + smoke (lint, typecheck, build) per gate; the COMPLETE
  profile (full Vitest, scripts, audit-baseline, build+bundle, full
  Playwright, CAPTCHA, plus V-DB database proof where applicable) runs at
  every phase checkpoint `C-n` and at every V-DB gate. Full Playwright +
  CAPTCHA evidence for Phase 1 gates accumulates at `C-1`. Zero hidden
  retries still YELLOW everywhere.
- Contract-doc freeze: `premium-product-contract.md`, `security.md`,
  `billing-architecture.md`, `finance-architecture.md` and other contract docs
  are not edited per gate; per-gate evidence goes only to
  `product-completion-execplan.md` + roadmap appendix. Exceptions need an
  explicit amendment gate.
- Bundle-delta rule: any gate growing `initialStaticClosureGzip` by more than
  5 KiB or `totalAppJsGzip` by more than 10 KiB versus its phase checkpoint
  must justify in its record, else STOP.
- Any pause longer than 7 days triggers a mini `R-1` (environment re-verify)
  before resuming.

| Gate | State | Scope |
|---|---|---|
| `R-0` | `COMPLETE` | Gate 33 resume audit: all 19 dirty paths verified in Gate 33 scope, no split needed |
| `R-1` | `COMPLETE` | Environment re-verify 2026-09-29: Docker up, typecheck/lint green, no scope edits (Node pin deferred to a future scoped gate) |
| `N-0` | `COMPLETE` | This governance amendment: OD-022 registry entry, queue/handoff/execplan updates, a11y `removeByGate` fix, 44–79 contract completion |
| `F-0` | `AUTHORIZED_AUTO` | Read-only funding reconnaissance: repo visibility, Actions cost, Supabase Pro, counsel estimate → launch-budget table, zero payments |
| `W-1…W-5` | `PLANNED` | Read-only Gate 15-b precondition re-verification at each checkpoint; any drift is YELLOW |
| `C-1` | `GREEN` | End of Phase 1 (Gate 43): full-profile proof reviewed and accepted 2026-09-29 (OD-023); analytics → new gate `AN-1`; `CURRENCY_BY_LANGUAGE` kept, audited by Gate 44. Phase 2 open. |
| `AN-1` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Privacy-safe product analytics in Phase 2 (after Gate 46): audit options, owner picks the approach inside the gate, implement, prove no PII exfiltration and no third-party tracker without a separate owner choice |
| `C-2` | `GREEN` | End of Phase 2 (Gate 46 + AN-1): accepted 2026-09-29; estimates stand; W-2 recorded as owner action (no remote session available). Phase 3 open. |
| `C-3` | `AWAITING_OWNER` | End of Phase 3 (Gate 51): fiscal-counsel budget decision; Tax stays draft-safe without it |
| `C-4` | `AWAITING_OWNER` | End of Phase 4 (Gate 58): recalibration only |
| `C-5` | `AWAITING_OWNER` | End of Phase 7 (Gate 79): funding, invite-only, Sentry path, Track B order |

Phases: 1 = Gates 33–43 (hardening) → C-1 (GREEN); 2 = 44–46 + AN-1 (currency truth, analytics) → C-2;
3 = 47–51 (Tax draft-safe) → C-3; 4 = 52–58 (provider-neutral AI) → C-4;
5 = 59–62 (voice/reminders/automations, no separate checkpoint);
6 = 63–69 (locales) → joins C-5; 7 = 70–79 (closure) → C-5 final.

### Extended-gate executable contracts — 44–79 (OD-022 completion of P-04)

Allowed paths are exhaustive; everything else is protected. Acceptance is
executable local proof under Tiered B.

| Gate | Allowed paths | Acceptance |
|---|---|---|
| `44` | docs + `fx` fixtures/tests only, no migration | executable currency fixtures + findings register green |
| `45` | `fx`/money math + migration/types/pgTAP/wire + docs | exact decimals, currency separation, rollback proof |
| `46` | currency UI/reports/exports/i18n/tests + docs | no implied invalid totals; no provider FX/advice/pricing |
| `47` | tax framework/sources/tests/docs (new `features/tax` may open) | versioned registry + draft flags + no-advice boundary; legal packet started |
| `48` | tax MD/RO packs/fixtures/docs | non-effective drafts + provenance + missing-source states only |
| `49` | tax workflow/audit/tests/docs | deterministic classify/review/override/unknown + provenance |
| `50` | tax export manifest/tests/docs | versioned formula-safe manifest, reproducible trail, no transmission |
| `51` | tax labels/consent/a11y/i18n/tests/docs | draft-safe closure; jurisdictional content stays `AWAITING_OWNER_LEGAL` |
| `52` | `ai` adapters/context/tests + boundary-test amendment + docs | replaceable interfaces, bounded context, zero default network; boundary tests explicitly allowlisted |
| `53` | ai consent/redaction/tests/docs | opt-in boundaries, allowlists, redaction tests, local deletion |
| `54` | ai explanations + source links/tests/docs | grounded, uncertainty-labelled, no mutation, no advice |
| `55` | signals/history/dismiss/tests/docs (+migration if bounded store needed) | deterministic explainable signals, false-positive controls |
| `56` | scenario explainers/tests/docs | existing schedules only, no new formula/advice |
| `57` | orchestration/provenance/review states/tests/docs | manual fallback, failure isolation, no paid OCR/provider |
| `58` | golden fixtures/safety tests/docs | injection/leak/grounding/no-mutation/offline proof |
| `59` | voice capture/fallback/tests/docs | local interface, explicit recording states, no upload |
| `60` | voice review/confirm/tests/docs + `public/_headers` directive | review-before-apply, zero silent mutation |
| `61` | reminders/permissions/timezone/tests/docs | deterministic local schedules, dismiss/snooze, no provider |
| `62` | rules/dry-run/audit/tests/docs (+migration if store needed) | reviewable rules, idempotency, explicit enable/disable |
| `63` | BCP-47 registry/tooling/completeness checker/docs — BLOCKS 64–67 | PC-05 resolved + checker green before any dictionary work |
| `64`–`67` | locale dictionaries/tests/docs only | completeness checker + visual gates per locale; no locale enabled until green |
| `68` | format/plural/timezone/tests/docs | exact money unchanged; display boundaries fixture-proven |
| `69` | locale QA matrix/tests/docs | dictionary/pseudo/RTL/keyboard/overflow/route proof |
| `70`–`75` | respective regression surfaces/tests/docs (+migration only if 75 proves a defect) | matrices green; baseline shrinks only with reproduced proof |
| `76` | synthetic E2E journeys/tests/docs | no real user/data/provider/payment/remote |
| `77` | RC audit/tests/docs | fresh-install proof + complete finding inventory |
| `78` | Gate 77 findings only + docs | zero unexplained baseline delta |
| `79` | acceptance/handoff docs | clean tree, stopped services, deferred-work handoff; no launch-ready claim |

### Gate contracts and order

| Gate | State | Scope | Allowed paths; everything else protected | Validation | Stop condition | Commit subject | Permitted verdict |
|---|---|---|---|---|---|---|---|
| `20-a` | `COMPLETE` | Canonical remaining-work audit and collision-free Track A/Track B roadmap | `docs/gate-queue.md`, `docs/agent-handoff.md`, `docs/owner-decisions.md`, `docs/launch-roadmap.md` | `V-DOC`; exact baseline and four-path diff; exact-SHA CI/E2E success at `59f10d3` | Scope outside four docs; unresolved contradiction affecting authorization | `docs(product): map local completion track` | Roadmap complete; `20-b` next |
| `20-b` | `COMPLETE` | Reconcile `F-11-8/9`: Recurring/Budget viewer write controls and dependent-query errors | Planning Recurring/Budget components/hooks/tests and required RO/EN keys; canonical docs | `V-FE`; owner/admin/member/viewer and failed-query matrices; four reviewed in-memory visual captures; exact-SHA CI/E2E success at `cf5b52a` | Any role/entitlement formula change or financial result change | `fix(planning): enforce read-only and truthful states` | Guards/errors green; `21` next |
| `21` | `COMPLETE` | Reconcile `F-11-10`: bounded planning histories and server-side interest totals | Planning services/hooks/components/tests; one new local migration and generated types if required; canonical docs | `V-DB`; 5,000-row completeness per history, exact index `EXPLAIN`, 52 pgTAP assertions, 580 PostgREST assertions, rollback rehearsal, full local application/Playwright proof; exact-SHA CI/E2E success at `04b626a` | Formula/currency semantics cannot remain identical | `perf(planning): bound history and aggregate totals` | Planning reads complete and bounded; `22` next |
| `22` | `LOCAL_COMPLETE_REMOTE_VALIDATION_DEFERRED` | Account/category archive and restore lifecycle consistency | Finance/Money lifecycle UI/services/tests; new local migration/types; canonical docs | `V-DB`; checked `SECURITY INVOKER` archive/restore RPCs, direct-write denial, account-limit/system-category/RLS/money invariants, 45 focused and 1,082 full pgTAP assertions, 595 wire assertions, indexed lock plans, rollback to migration 46, deterministic types, full application/Playwright proof and reviewed 320/1440 captures; GitHub jobs were refused before runner allocation solely for billing | Destructive restore ambiguity or balance change | `feat(money): complete account and category lifecycle` | Local complete; remote validation accumulated for the final checkpoint |
| `23` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Transaction archive/restore lifecycle, including receipt/transfer ownership constraints | Finance/Money/receipt transaction lifecycle; migration/types/tests; canonical docs | `V-DB`; checked `SECURITY INVOKER` RPCs, direct-write denial, parent-owned refusal, archived-account restore refusal, transfer/effect invariants, 60 focused and 1,143 full pgTAP assertions, 628 wire assertions, archived keyset plan, rollback to migration 47, deterministic types, full application/Playwright proof and reviewed 320/1440 captures | Any possibility of double effect, orphan, or silent data loss | `feat(money): complete transaction lifecycle` | Local green; remote validation accumulated for the final checkpoint |
| `24` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Goal, reserve/interest event, recurring-rule, budget-period and import-profile restore consistency | Planning/reconciliation lifecycle paths; migration 49/types/tests; canonical docs | `V-DB`; 12 checked `SECURITY INVOKER` verbs, direct-write/role denial, exact status provenance, dependency/conflict and reserve/interest invariants, 95 focused and 1,238 full pgTAP assertions, 628 wire assertions, indexed locks, rollback to migration 48, deterministic types, full application/Playwright proof and reviewed 320/1440 Restore-only captures | Domain status cannot be preserved without owner choice | `feat(planning): complete lifecycle consistency` | Local green; deferred lifecycle backlog closed and remote validation accumulated for the final checkpoint |
| `25` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Documents data layer: bounded receipts, permission composition, truthful detail/history states | Receipts/Documents data/hooks/components/tests; migration 50/types; canonical docs and ExecPlan | `V-DB`; 21 focused and 1,259 full pgTAP assertions, 667 wire assertions, exact index plans, rollback to migration 49, deterministic types, 23 focused app tests, full application/Playwright/CAPTCHA proof | Photo/raw OCR persistence or permission widening | `fix(documents): harden receipt data access` | Documents data contract locally green; remote validation accumulated for the final checkpoint |
| `26` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Documents production-grade IA and discoverable scan/review flow; remove obsolete placeholder behavior while paid OCR stays off | Documents/receipts/Add/navigation/env/i18n/tests/dev preview; canonical docs | `V-FE`; shared local Capture -> Review -> Save flow, owner/admin/member versus viewer and account-prerequisite states, 55 focused tests, RO/EN/pseudo-LTR/pseudo-RTL at 320–1440, real Chromium a11y capture, full application/Playwright/CAPTCHA proof, all bundle budgets green | Navigation change beyond approved seven destinations or paid OCR | `feat(documents): complete receipt experience` | Documents locally complete; remote validation accumulated for the final checkpoint |
| `27` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Reports architecture and database summary contracts using existing financial truth | Reports service/model/tests; migration 51/types/pgTAP/wire; canonical docs | `V-DB`; three bounded `SECURITY INVOKER` summaries, exact decimal text, currency/status provenance, canonical net-worth effects, 30 focused and 1,289 full pgTAP assertions, 772 wire assertions, exact index plans, rollback to migration 50, deterministic types, full application/Playwright/CAPTCHA proof | Any new formula or cross-currency total without approved semantics | `feat(reports): add auditable report summaries` | Report data layer locally green; remote validation accumulated for the final checkpoint |
| `28` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Reports Overview in both modes; Advanced filters/comparisons and explicit spreadsheet export | Reports UI/i18n/tests/dev preview, route/nav flags; approved export helper/dependency; canonical docs | `V-FE`; same exact data in both modes, per-currency/no-FX proof, owner-only four-sheet XLSX with exact text money, RO/EN/pseudo-RTL at 320–1440, full local application/Playwright/CAPTCHA proof; all fail-level bundle budgets pass with a documented 654.01 KiB absolute-total warning | New entitlement/pricing or materially different report catalog choice | `feat(reports): deliver reports experience` | Reports locally green; remote validation accumulated for the final checkpoint |
| `29` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Provider-free Moneiro AI architecture: read-only deterministic explanation layer over existing outputs | AI model/service/tests and canonical docs; no provider SDK, secret, or network call | `V-FE`; 16 focused tests prove exact source copying, attribution, fail-closed source states, deterministic/offline behavior and structural absence of provider/network/mutation/calculation primitives; full local application, Playwright and CAPTCHA proof green | Provider, paid service, advice claim, or new financial calculation required | `feat(ai): add deterministic insight engine` | Provider-free engine locally green; UI remains Gate 30 and remote validation is accumulated for the final checkpoint |
| `30` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Moneiro AI surface with approved name, preset questions and explicit unavailable/offline states | AI UI/i18n/tests/dev preview, route/navigation placeholder removal; canonical docs | `V-FE`; five bounded presets, exact source attribution, fail-closed missing/loading/error/offline/incomplete states, RO/EN/pseudo-RTL from 320–1440, read-only/no-network structural proof, full local application/Playwright/CAPTCHA validation | Conversational free-form/provider choice or navigation change required | `feat(ai): deliver read-only insight experience` | Moneiro AI surface locally complete; remote validation accumulated for the final checkpoint |
| `31` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Settings regrouped into the seven approved groups, Help reachability, truthful profile error/retry and support/about facts | Settings/Help/i18n/tests/dev preview; canonical docs | `V-FE`; exact seven-group order, unchanged controls/permissions, generic profile error/retry, canonical support/legal destinations, RO/EN/pseudo-RTL 320–1440, 31 focused tests, full local application/Playwright/CAPTCHA proof; all fail-level bundle budgets pass with documented 667.88 KiB absolute and +15.6% relative warnings | New setting, legal assertion, or account permission change | `feat(settings): complete account settings experience` | Settings locally complete; remote validation accumulated for the final checkpoint |
| `32` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | App-wide loading/error/retry/empty/not-found truthfulness | Today/Money/Plans/Documents/Reports/AI containers/views/tests and shared state primitives; canonical docs | `V-FE`; 211 focused tests, 302 Vitest files / 4,200 tests, 320 script tests, 33 a11y tests with the exact three known Onboarding findings, build/bundle, 4,005 Playwright tests plus 843 contractual skips, five real local CAPTCHA tests, reviewed 320–1440 state captures | Error semantics require backend/product policy change | `fix(ui): make application states truthful` | State matrix locally green; remote validation accumulated for the final checkpoint |
| `33` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Route/deep-link/refresh/back behavior and flag removal after real surfaces ship | Routes/guards/navigation/page tests and canonical docs | Tiered B at `d817479`: 45 focused unit tests, full Vitest 4,226, scripts 320, audit-baseline, build+bundle with WARN-tier total 669.13 KiB, targeted Playwright 155 passed / 643 contractual skips; full Playwright + CAPTCHA deferred to `C-1` | Approved navigation topology would change | `fix(routing): complete deep-link contracts` | Route matrix locally green; `34` next |
| `34` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Remove raw ISO output and centralize locale/timezone display across all surfaces | Date formatting helpers, affected components/i18n/tests; canonical docs | `V-FE`; RO/EN/pseudo-RTL and timezone boundary fixtures | Stored date or financial period semantics would change | `fix(i18n): localize all displayed dates` | Zero raw ISO display |
| `35` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Simple/Advanced parity for newly completed Documents/Reports/AI and remaining approved advanced controls | Display-mode containers/contracts/tests and affected UI; canonical docs | `V-FE`; structural no-math/no-query/no-RLS mode proof | Any change to locked mode matrix | `feat(ui): complete display-mode parity` | Mode contract green |
| `36` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Responsive 320–1440, 200% reflow, clipping/overflow and touch-target remediation | Affected UI/styles/tests/dev previews; canonical docs | `V-FE`; capture matrix, zero assertion failures | Two materially different UX variants | `fix(ui): harden responsive product surfaces` | Preview `TECHNICALLY_ACCEPTED` |
| `37` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Keyboard, focus, screen-reader semantics and elimination of the three remaining reproducible a11y findings | Affected UI/a11y tests and exact baseline entries; canonical docs | `V-FE`; axe/manual keyboard/focus; baseline only shrinks with reproduced proof | Finding needs semantic product redesign | `fix(a11y): close remaining accessibility findings` | Zero known reproducible findings |
| `38` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | RO/EN dictionary parity, pseudo-RTL, plural/long-copy and dev-copy audit | i18n dictionaries/helpers/tests and affected UI; canonical docs | `V-FE`; dictionary/pseudo/RTL visual matrix | Translation entails legal wording | `fix(i18n): complete bilingual and rtl coverage` | Locale matrix green |
| `39` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | PWA install/offline/update flow and deterministic cache boundaries | PWA/components/env/tests/manifest/service-worker config; canonical docs | `V-FE`; installability, offline fallback, update prompt, cache audit | Store submission, public deploy, or destructive cache behavior | `feat(pwa): complete offline and update experience` | PWA local contract green |
| `40` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Dead exports/components/services, temporary casts, query ceilings and bundle/performance cleanup | Proven offenders and tests; bundle baseline only with separately justified improvement; canonical docs | `V-FE`; unused graph, query inventory, bundle budgets | Public API consumer unknown or baseline inflation | `refactor(app): remove completion-track debt` | Hygiene/performance green |
| `41` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Full local Supabase/RLS/RPC/security audit and repair of repository-authoritative findings only | New migrations/pgTAP/wire/types/security docs; no remote/dev-project mutation | `V-DB`; anon/auth/household/role matrices and advisors | Remote-only evidence, permission change, or financial invariant change | `fix(security): close local database findings` | Local security green; `F-14-a-1` remains Track B |
| `42` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Export, deletion, retention and billing Test Mode regression proof | Existing feature/tests/docs; code only for demonstrated local defect | `V-DB`; export allowlist/formula defense, deletion/tombstone, no-Live structural proof | Legal retention choice, Live billing, real deletion, or provider call | `test(release): verify lifecycle and test billing` | Local lifecycle/billing proof green |
| `43` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Final fresh-local rehearsal, complete product walkthrough, visual matrix and canonical Track A closeout | Tests/previews plus four canonical autopilot docs; fixes only through a newly recorded scoped gate | Tiered B full Phase 1 proof: pgTAP 1,289, wire 772, Vitest 4,231, scripts 321, Playwright 4,280/0 failed, CAPTCHA 5/5, reviewed captures, clean tree | Any open Track A finding or non-green workflow | `chore(release): close local product completion track` | Track A complete; `C-1` next, Track B deferred |
| `FINAL-REMOTE-VALIDATION` | `DEFERRED_UNTIL_OWNER_FUNDING` | Consolidated GitHub CI/E2E and Production Launch Track after local Product Completion | No mutation until a fresh funded owner gate; canonical docs only for current deferral | Resolve GitHub Actions billing, integrate the complete local branch into master once, exact-SHA CI/E2E, then separately authorized Pro/backups/LPP/Gate 15-b/deploy/smoke sequence | Any absent funding/approval, failed remote validation, Production precondition drift, or secret/payment step | owner-gate subject to be defined | Remote CI/E2E and Production launch remain deferred |

### Extended Local Product Completion — Gates 44–79

Gate `43` retains its historical checkpoint meaning, but is not the terminal
objective under `OD-021`. After it is locally green, continue through this
sequence. All verdicts are local-only; exact acceptance evidence and open
findings are tracked in `product-completion-execplan.md`.

| Gate | State | Scope | Profile / dependency | Stop condition | Commit subject |
|---|---|---|---|---|---|
| `44` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Audit multi-currency source-of-truth, rounding, dates, and aggregates | `V-DB` after 43 | New formula or rate-source decision | `docs(product): audit currency truth` |
| `45` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Repair demonstrated multi-currency data/math defects | `V-DB` after 44 | Unapproved conversion or cross-currency semantics | `fix(money): reconcile multi-currency contracts` |
| `46` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Make multi-currency UI, reports, and exports truthful | `V-FE` after 45 | Provider FX, advice, or pricing change | `fix(ui): make currency presentation truthful` |
| `47` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Versioned Tax Organizer framework and source registry | `V-DB` after 46 | Legal formula or effective legal content | `feat(tax): establish organizer framework` |
| `48` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Moldova/Romania draft packs, fixtures, provenance, and missing-source states | `V-DB` after 47 | Current-law/filing assertion without legal approval | `feat(tax): add draft jurisdiction packs` |
| `49` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Deterministic tax classify/review/override/unknown workflow | `V-DB` after 47–48 | Autonomous filing or legal conclusion | `feat(tax): add classification review` |
| `50` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Accountant export manifest and reproducible audit trail | `V-DB` after 49 | External submission or transmission | `feat(tax): add accountant export trail` |
| `51` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Tax draft labels, consent, explainability, a11y, and local safety closure | `V-FE` after 47–50 | Jurisdictional content remains `AWAITING_OWNER_LEGAL` | `test(tax): close local organizer safety` |
| `52` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Provider-neutral AI adapters and bounded context | `V-FE` after 30 | Provider, SDK, secret, purchase, or remote call | `feat(ai): add provider-neutral adapters` |
| `53` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | AI consent, allowlists, privacy boundaries, and redaction | `V-FE` after 52 | New legal claim or hidden telemetry | `feat(ai): enforce consent and redaction` |
| `54` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Grounded transaction and budget explanations | `V-FE` after 52–53 | Advice claim or new calculation | `feat(ai): explain money and budgets` |
| `55` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Explainable unusual-spend detection | `V-DB` after 52–53 | Credit/risk scoring or opaque inference | `feat(ai): detect unusual spending` |
| `56` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Grounded goal, savings, and debt scenarios | `V-FE` after 52–53 | New recommendation formula or advice | `feat(ai): explain plans and scenarios` |
| `57` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Provider-neutral AI/Documents/OCR/Tax orchestration | `V-FE` after 51–56 | Paid OCR/provider or legal interpretation | `feat(ai): integrate documents and tax context` |
| `58` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | AI golden evals, injection/leak, grounding, and no-mutation proof | `V-FE` after 52–57 | Live/provider evaluation | `test(ai): close local safety evaluation` |
| `59` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Provider-neutral voice capture with manual fallback | `V-FE` after 58 | Paid STT, remote audio, secret, or provider | `feat(voice): add provider-neutral capture` |
| `60` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Voice review, correction, cancel, ambiguity, and confirmation | `V-FE` after 59 | Any silent financial mutation | `feat(voice): require explicit confirmation` |
| `61` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Local reminders, permissions, timezone, dismiss, and snooze | `V-FE` after 60 | Push/email/SMS provider | `feat(reminders): add local schedules` |
| `62` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Reviewable local automations, dry-run, audit, and idempotency | `V-DB` after 61 | Unattended financial or remote mutation | `feat(automation): add reviewable local rules` |
| `63` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Canonical BCP-47 locale/bundle/fallback contract | `V-FE` after 62 | Material regional product/legal decision | `feat(i18n): establish locale bundle contract` |
| `64` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Western and Nordic locale bundles | `V-FE` after 63 | Effective legal translation | `feat(i18n): add western and nordic locales` |
| `65` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Portuguese and Spanish regional variants | `V-FE` after 63 | Invented regional legal content | `feat(i18n): add portuguese and spanish variants` |
| `66` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Arabic variants, Hebrew, bidi, and RTL layout | `V-FE` after 63 | Unresolved materially different locale mapping | `feat(i18n): add rtl locale coverage` |
| `67` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | CJK, Indic, and Indonesian locale bundles | `V-FE` after 63 | Enabling an incomplete locale | `feat(i18n): add asian locale coverage` |
| `68` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Locale-sensitive numeric, currency, date, plural, and timezone behavior | `V-FE` after 64–67 | Stored money/date semantic change | `fix(i18n): localize numeric and temporal formats` |
| `69` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Linguistic, pseudo, RTL, a11y, and 200% locale QA | `V-FE` after 64–68 | Unreviewed legal text becoming effective | `test(i18n): close locale quality matrix` |
| `70` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Final Auth/onboarding/household/role regression matrix | `V-DB` after 69 | New invite-only mechanism | `test(auth): close onboarding and roles matrix` |
| `71` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Final Settings/mode/entitlement/billing Test Mode matrix | `V-FE` after 70 | Live billing or provider mutation | `test(settings): close modes and test billing` |
| `72` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Final PWA install/offline/update/cache audit | `V-FE` after 71 | Public deploy or destructive cache change | `test(pwa): close offline release contract` |
| `73` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Final keyboard/focus/screen-reader/RTL/200% closure | `V-FE` after 72 | Unproven baseline removal | `fix(a11y): close final accessibility findings` |
| `74` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Final responsive, pagination, performance, and bundle closure | `V-FE` after 73 | Unjustified budget inflation | `perf(app): close responsive and bundle budgets` |
| `75` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Final local security/export/deletion/retention consolidation | `V-DB` after 74 | Legal retention or Production mutation | `test(security): close local lifecycle audit` |
| `76` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Cross-feature synthetic integration E2E | `V-DB` after 75 | Real user/data, provider, payment, or remote | `test(e2e): verify integrated product journeys` |
| `77` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Fresh local release-candidate audit and finding inventory | `V-DB` after 76 | Any failed proof or unresolved local finding | `chore(release): audit local release candidate` |
| `78` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Remediate only Gate 77 findings and repeat full proof | Gate-specific plus `V-DB` after 77 | New owner/legal/provider decision | `fix(release): resolve local rc findings` |
| `79` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Final Local Acceptance and deferred-work handoff | `V-DB` after 78 | Any non-green local proof or launch-ready claim | `chore(release): complete local acceptance` |

## Track C — competitor integration (OD-024)

Source plan: `docs/competitor-integration-plan.md`. Branch
`feature/competitor-integration` (from `product/local-completion`). Local
only; one distinct commit per gate; `V-FE` or `V-DB` by scope; no provider,
no advice, no Production mutation. Verdicts stay
`LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`.

| Gate | State | Scope | Profile | Stop condition |
|---|---|---|---|---|
| `CI-A1` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Bill calendar: pure upcoming-items model + Today card + Plans calendar, in-app alert window | `V-FE` (`V-DB` if a preference column is added) | Push/e-mail channel or cross-currency total |
| `CI-A6` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Spending pace line: month-to-date cumulative vs previous month and budget, plus a labelled linear month-end estimate | `V-FE` | Any formula beyond cumulative sums and that one labelled linear estimate |
| `CI-A2` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Recurring/subscription detection proposals (confirm to create rule) | `V-FE`/`V-DB` | Silent rule creation |
| `CI-A3` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Day-by-day cash-flow forecast per currency | `V-FE` | FX conversion or advice |
| `CI-A4` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Daily allowance mode over safe-to-spend | `V-FE` | Change to safe-to-spend formula |
| `CI-A5` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Month-over-month comparison + category watchlist | `V-FE`/`V-DB` | New summary formula |
| `CI-A7` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Low-balance and budget-threshold in-app alerts | `V-FE` | Push/e-mail channel |
| `CI-A8` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | What-if scenarios on the forecast (no writes) | `V-FE` | Any mutation |
| `CI-A9` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Net-worth history chart | `V-FE`/`V-DB` | Investment/crypto valuation provider |
| `CI-C1` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Categorization rules: table + RLS + pgTAP, management UI, suggestions on entry | `V-DB` | Silent recategorization of existing rows |
| `CI-C2` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Tags and subcategories on transactions (receipt/photo link on existing transactions deferred: needs storage upload scope) | `V-DB` | Double counting in reports |
| `CI-C3` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | One-tap entry: calculator-style quick add with last-used defaults. Manifest shortcuts deferred: docs/pwa-architecture.md forbids them until an owner-approved contract amendment | `V-FE` | Native widget or new permission |
| `CI-C5` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | “To review” inbox with bulk edit (review marks in their own table; bulk mark-reviewed and set-category, both behind a counted confirmation) | `V-DB` | Bulk write without explicit confirmation |
| `CI-C6` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Transaction templates | `V-FE`/`V-DB` | – |
| `CI-C7` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Travel mode (temporary currency + event tag; per-browser, reuses C2 tags, no FX conversion) | `V-FE`/`V-DB` | FX conversion without an approved rate source |
| `CI-C8` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Hide unused Plans tabs (global navigation stays locked by OD-001) | `V-FE` | Hiding data or disabling a financial calculation |
| `CI-C9` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Category templates at onboarding + saved views (student, family and freelancer sets on Categories add only missing categories; saved Transactions views are per-browser) | `V-FE`/`V-DB` | – |
| `CI-C10` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Category icons and colours | `V-DB` | Colour-only meaning |
| `CI-C13` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Adaptive ordering of most-used categories (form and quick add) | `V-FE` | Hidden telemetry |
| `CI-C4`, `CI-C11`, `CI-C12` | `PLANNED` | Receipt QR research, location, statement photo / chat parsing | – | Owner decision per plan |
| `CI-B*`, `CI-D*`, `CI-E*` | `PLANNED` | See plan | – | Owner decision per plan table |

### Track B remains unchanged

Gate `15-b` stays `AWAITING_OWNER / DEFERRED_UNTIL_PRO`. Gates `16–19` stay
`BLOCKED`. `F-14-a-1` is remote development-project drift and is not authority
for local Track A; no Track A gate may mutate `moneiro-dev` or `moneiro-prod`.
