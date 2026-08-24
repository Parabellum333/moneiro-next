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

Owner decision `OD-019` authorizes every `AUTHORIZED_AUTO` gate below. The
track contains **25 real gates**: the audit/roadmap gate `20-a`, followed by 24
implementation and proof gates through `43`. Gates are executed in dependency
order; a later independent GREEN gate may proceed when an earlier gate is
`AWAITING_OWNER`, but no dependency may be skipped.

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

### Gate contracts and order

| Gate | State | Scope | Allowed paths; everything else protected | Validation | Stop condition | Commit subject | Permitted verdict |
|---|---|---|---|---|---|---|---|
| `20-a` | `COMPLETE` | Canonical remaining-work audit and collision-free Track A/Track B roadmap | `docs/gate-queue.md`, `docs/agent-handoff.md`, `docs/owner-decisions.md`, `docs/launch-roadmap.md` | `V-DOC`; exact baseline and four-path diff; exact-SHA CI/E2E success at `59f10d3` | Scope outside four docs; unresolved contradiction affecting authorization | `docs(product): map local completion track` | Roadmap complete; `20-b` next |
| `20-b` | `COMPLETE` | Reconcile `F-11-8/9`: Recurring/Budget viewer write controls and dependent-query errors | Planning Recurring/Budget components/hooks/tests and required RO/EN keys; canonical docs | `V-FE`; owner/admin/member/viewer and failed-query matrices; four reviewed in-memory visual captures; exact-SHA CI/E2E success at `cf5b52a` | Any role/entitlement formula change or financial result change | `fix(planning): enforce read-only and truthful states` | Guards/errors green; `21` next |
| `21` | `COMPLETE` | Reconcile `F-11-10`: bounded planning histories and server-side interest totals | Planning services/hooks/components/tests; one new local migration and generated types if required; canonical docs | `V-DB`; 5,000-row completeness per history, exact index `EXPLAIN`, 52 pgTAP assertions, 580 PostgREST assertions, rollback rehearsal, full local application/Playwright proof; exact-SHA CI/E2E success at `04b626a` | Formula/currency semantics cannot remain identical | `perf(planning): bound history and aggregate totals` | Planning reads complete and bounded; `22` next |
| `22` | `LOCAL_COMPLETE_REMOTE_VALIDATION_DEFERRED` | Account/category archive and restore lifecycle consistency | Finance/Money lifecycle UI/services/tests; new local migration/types; canonical docs | `V-DB`; checked `SECURITY INVOKER` archive/restore RPCs, direct-write denial, account-limit/system-category/RLS/money invariants, 45 focused and 1,082 full pgTAP assertions, 595 wire assertions, indexed lock plans, rollback to migration 46, deterministic types, full application/Playwright proof and reviewed 320/1440 captures; GitHub jobs were refused before runner allocation solely for billing | Destructive restore ambiguity or balance change | `feat(money): complete account and category lifecycle` | Local complete; remote validation accumulated for the final checkpoint |
| `23` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Transaction archive/restore lifecycle, including receipt/transfer ownership constraints | Finance/Money/receipt transaction lifecycle; migration/types/tests; canonical docs | `V-DB`; checked `SECURITY INVOKER` RPCs, direct-write denial, parent-owned refusal, archived-account restore refusal, transfer/effect invariants, 60 focused and 1,143 full pgTAP assertions, 628 wire assertions, archived keyset plan, rollback to migration 47, deterministic types, full application/Playwright proof and reviewed 320/1440 captures | Any possibility of double effect, orphan, or silent data loss | `feat(money): complete transaction lifecycle` | Local green; remote validation accumulated for the final checkpoint |
| `24` | `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` | Goal, reserve/interest event, recurring-rule, budget-period and import-profile restore consistency | Planning/reconciliation lifecycle paths; migration 49/types/tests; canonical docs | `V-DB`; 12 checked `SECURITY INVOKER` verbs, direct-write/role denial, exact status provenance, dependency/conflict and reserve/interest invariants, 95 focused and 1,238 full pgTAP assertions, 628 wire assertions, indexed locks, rollback to migration 48, deterministic types, full application/Playwright proof and reviewed 320/1440 Restore-only captures | Domain status cannot be preserved without owner choice | `feat(planning): complete lifecycle consistency` | Local green; deferred lifecycle backlog closed and remote validation accumulated for the final checkpoint |
| `25` | `AUTHORIZED_AUTO` | Documents data layer: bounded receipts, permission composition, truthful detail/history states | Receipts/Documents data/hooks/components/tests; migration/types if needed; canonical docs | `V-DB` if SQL changes, otherwise `V-FE`; large-list and role matrix | Photo/raw OCR persistence or permission widening | `fix(documents): harden receipt data access` | Documents data contract green |
| `26` | `AUTHORIZED_AUTO` | Documents production-grade IA and discoverable scan/review flow; remove obsolete placeholder behavior while paid OCR stays off | Documents/receipts/Add/navigation/env/i18n/tests/dev preview; canonical docs | `V-FE`; 320–1440, RO/EN/pseudo-RTL, a11y capture | Navigation change beyond approved seven destinations or paid OCR | `feat(documents): complete receipt experience` | Documents locally complete |
| `27` | `AUTHORIZED_AUTO` | Reports architecture and database summary contracts using existing financial truth | Reports service/model/tests; new local migrations/types/pgTAP/wire; canonical docs | `V-DB`; exact decimals, currencies, date filters, explainability | Any new formula or cross-currency total without approved semantics | `feat(reports): add auditable report summaries` | Report data layer green |
| `28` | `AUTHORIZED_AUTO` | Reports Overview in both modes; Advanced filters/comparisons and explicit spreadsheet export | Reports UI/i18n/tests/dev preview, route/nav flags; approved export helper/dependency; canonical docs | `V-FE`; Simple/Advanced parity, export fixture verification | New entitlement/pricing or materially different report catalog choice | `feat(reports): deliver reports experience` | Reports locally complete |
| `29` | `AUTHORIZED_AUTO` | Provider-free Moneiro AI architecture: read-only deterministic explanation layer over existing outputs | AI model/service/tests and canonical docs; no provider SDK, secret, or network call | `V-FE`; source attribution, no mutation imports/calls, offline behavior | Provider, paid service, advice claim, or new financial calculation required | `feat(ai): add deterministic insight engine` | Provider-free engine green |
| `30` | `AUTHORIZED_AUTO` | Moneiro AI surface with approved name, preset questions and explicit unavailable/offline states | AI UI/i18n/tests/dev preview, route/navigation placeholder removal; canonical docs | `V-FE`; RO/EN/pseudo-RTL, read-only and no-network structural proof | Conversational free-form/provider choice or navigation change required | `feat(ai): deliver read-only insight experience` | AI surface locally complete |
| `31` | `AUTHORIZED_AUTO` | Settings regrouped into the seven approved groups, Help reachability, truthful profile error/retry and support/about facts | Settings/Help/i18n/tests/dev preview; canonical docs | `V-FE`; seven-group structural contract and failed-profile state | New setting, legal assertion, or account permission change | `feat(settings): complete account settings experience` | Settings locally complete |
| `32` | `AUTHORIZED_AUTO` | App-wide loading/error/retry/empty/not-found truthfulness | Today/Money/Plans/Documents/Reports/AI containers/views/tests and shared state primitives; canonical docs | `V-FE`; fault matrix for every top-level route | Error semantics require backend/product policy change | `fix(ui): make application states truthful` | State matrix green |
| `33` | `AUTHORIZED_AUTO` | Route/deep-link/refresh/back behavior and flag removal after real surfaces ship | Routes/guards/navigation/page tests and canonical docs | `V-FE`; every public/app/detail deep link and 404 | Approved navigation topology would change | `fix(routing): complete deep-link contracts` | Route matrix green |
| `34` | `AUTHORIZED_AUTO` | Remove raw ISO output and centralize locale/timezone display across all surfaces | Date formatting helpers, affected components/i18n/tests; canonical docs | `V-FE`; RO/EN/pseudo-RTL and timezone boundary fixtures | Stored date or financial period semantics would change | `fix(i18n): localize all displayed dates` | Zero raw ISO display |
| `35` | `AUTHORIZED_AUTO` | Simple/Advanced parity for newly completed Documents/Reports/AI and remaining approved advanced controls | Display-mode containers/contracts/tests and affected UI; canonical docs | `V-FE`; structural no-math/no-query/no-RLS mode proof | Any change to locked mode matrix | `feat(ui): complete display-mode parity` | Mode contract green |
| `36` | `AUTHORIZED_AUTO` | Responsive 320–1440, 200% reflow, clipping/overflow and touch-target remediation | Affected UI/styles/tests/dev previews; canonical docs | `V-FE`; capture matrix, zero assertion failures | Two materially different UX variants | `fix(ui): harden responsive product surfaces` | Preview `TECHNICALLY_ACCEPTED` |
| `37` | `AUTHORIZED_AUTO` | Keyboard, focus, screen-reader semantics and elimination of the three remaining reproducible a11y findings | Affected UI/a11y tests and exact baseline entries; canonical docs | `V-FE`; axe/manual keyboard/focus; baseline only shrinks with reproduced proof | Finding needs semantic product redesign | `fix(a11y): close remaining accessibility findings` | Zero known reproducible findings |
| `38` | `AUTHORIZED_AUTO` | RO/EN dictionary parity, pseudo-RTL, plural/long-copy and dev-copy audit | i18n dictionaries/helpers/tests and affected UI; canonical docs | `V-FE`; dictionary/pseudo/RTL visual matrix | Translation entails legal wording | `fix(i18n): complete bilingual and rtl coverage` | Locale matrix green |
| `39` | `AUTHORIZED_AUTO` | PWA install/offline/update flow and deterministic cache boundaries | PWA/components/env/tests/manifest/service-worker config; canonical docs | `V-FE`; installability, offline fallback, update prompt, cache audit | Store submission, public deploy, or destructive cache behavior | `feat(pwa): complete offline and update experience` | PWA local contract green |
| `40` | `AUTHORIZED_AUTO` | Dead exports/components/services, temporary casts, query ceilings and bundle/performance cleanup | Proven offenders and tests; bundle baseline only with separately justified improvement; canonical docs | `V-FE`; unused graph, query inventory, bundle budgets | Public API consumer unknown or baseline inflation | `refactor(app): remove completion-track debt` | Hygiene/performance green |
| `41` | `AUTHORIZED_AUTO` | Full local Supabase/RLS/RPC/security audit and repair of repository-authoritative findings only | New migrations/pgTAP/wire/types/security docs; no remote/dev-project mutation | `V-DB`; anon/auth/household/role matrices and advisors | Remote-only evidence, permission change, or financial invariant change | `fix(security): close local database findings` | Local security green; `F-14-a-1` remains Track B |
| `42` | `AUTHORIZED_AUTO` | Export, deletion, retention and billing Test Mode regression proof | Existing feature/tests/docs; code only for demonstrated local defect | `V-DB`; export allowlist/formula defense, deletion/tombstone, no-Live structural proof | Legal retention choice, Live billing, real deletion, or provider call | `test(release): verify lifecycle and test billing` | Local lifecycle/billing proof green |
| `43` | `AUTHORIZED_AUTO` | Final fresh-local rehearsal, complete product walkthrough, visual matrix and canonical Track A closeout | Tests/previews plus four canonical autopilot docs; fixes only through a newly recorded scoped gate | `V-DB`; full Playwright/capture/CAPTCHA/build/bundle and clean-tree proof | Any open Track A finding or non-green workflow | `chore(release): close local product completion track` | Track A complete; Track B deferred |
| `FINAL-REMOTE-VALIDATION` | `DEFERRED_UNTIL_OWNER_FUNDING` | Consolidated GitHub CI/E2E and Production Launch Track after local Product Completion | No mutation until a fresh funded owner gate; canonical docs only for current deferral | Resolve GitHub Actions billing, integrate the complete local branch into master once, exact-SHA CI/E2E, then separately authorized Pro/backups/LPP/Gate 15-b/deploy/smoke sequence | Any absent funding/approval, failed remote validation, Production precondition drift, or secret/payment step | owner-gate subject to be defined | Remote CI/E2E and Production launch remain deferred |

### Track B remains unchanged

Gate `15-b` stays `AWAITING_OWNER / DEFERRED_UNTIL_PRO`. Gates `16–19` stay
`BLOCKED`. `F-14-a-1` is remote development-project drift and is not authority
for local Track A; no Track A gate may mutate `moneiro-dev` or `moneiro-prod`.
