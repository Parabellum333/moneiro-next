# Moneiro agent handoff

## Resume

Use: **“Continuă Moneiro de la următorul gate permis.”**

The next action comes only from [`gate-queue.md`](./gate-queue.md). At every
session start derive the actual branch, HEAD, subject, origin tracking state,
working tree, containers, and latest exact-SHA CI/E2E from their real systems.
Do not treat this snapshot or conversation memory as live Git/remote evidence.

## Project snapshot

- Project: Moneiro Premium 1.0
- Repository: `moneiro-next`
- Canonical local path: `C:\Users\Andrei\Desktop\programm\moneiro-next`
- Stack: React 18, TypeScript, Vite, Supabase/Postgres, Vitest, Playwright,
  Cloudflare Pages/PWA
- Public domain: `moneiro.app`
- Phase-D documentation parent verified from Git:
  `5231e4278d60285ea8bdc0890e7fa55450499786`
  (`chore(agent): establish durable Moneiro autopilot`). This is not a
  permanent HEAD; always derive the current one from Git.

Gates 1–13, Gate 14-a, Gate 14-a.3, Gate 14-b-a, and Gate 15-a are complete.
The authenticated Gate 14-b-b audit and its Gate 14-b-b.1 CAPTCHA-secret
rotation are complete, including the authorized canonical documentation
checkpoint. The active ordering and authorization are maintained in the queue.

Master Batch 2 authorizes a separate **Track A — local Product Completion**.
The historical plan contains 25 gates (`20-a`, `20-b`, then `21`–`43`). Owner
decision `OD-021` preserves every historical contract and extends the local
sequence collision-free through Gate `79`; the durable status/dependency map is
`product-completion-execplan.md`. `FINAL-REMOTE-VALIDATION` remains a distinct
funding-gated checkpoint after local completion. Gates `20-a`, `20-b`, and
`21` are complete and green in exact-SHA CI/E2E at `59f10d3`, `cf5b52a`, and
`04b626a`. Gate `22` is
`LOCAL_COMPLETE_REMOTE_VALIDATION_DEFERRED` at `62da4e7`: all local proof is
green, while GitHub refused CI/E2E before runner allocation solely because of
billing. Owner override `OD-020` authorizes Gate `23` and the remaining local
Track A gates without remote-green verdicts. Gates `23` through `42` are
`LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`; Gate `43` closed 2026-09-29 with
the complete Phase 1 proof (pgTAP 1,289, wire 772, Vitest 4,231, scripts
321, Playwright 4,280/0 failed, CAPTCHA 5/5, reviewed captures) and is
`LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`. Phase 1 (Gates 33–43) is locally
complete; owner checkpoint `C-1` is next (review + analytics and
`CURRENCY_BY_LANGUAGE` decisions); no Phase 2 work starts without a green
`C-1`. `master` stays untouched after `62da4e7`. Owner decision `OD-022` (2026-09-29) adopts Plan v2
(`docs/product-completion-plan-v2.md`): 7 phases with owner checkpoints
`C-1`–`C-5`, Tiered-B validation, contract-doc freeze, bundle-delta rule, and
the accepted npm-audit baseline update (`61ebaa8`). Track A
may use only local/throwaway Supabase and synthetic data and does not relax any
Production prohibition below.

Update 2026-09-30: `C-1` and `C-2` are GREEN. Gates `44`–`79` and `AN-1` are
`LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`, one commit each on
`product/local-completion` (Gate 79 at `16fc980`); per-gate SHAs and proof are
in `product-completion-execplan.md`. The Phase 3–6 modules (Tax, provider-
neutral AI, Voice, Reminders, Automations, locale contract) are pure `.ts`
libraries exercised only by tests: no shipped route or component imports them
yet. `C-3`/`C-4`/`C-5` remain owner actions, and `FINAL-REMOTE-VALIDATION`
remains deferred until owner funding; there is no further local gate in the
queue.

The 2026-08-24 read-only remaining-work audit found these concrete Track A
classes:

- the historical labels `F-11-8`, `F-11-9`, `F-11-10` survived without their
  original descriptions in any committed canonical document; current code
  evidence reconciles them as (8) missing viewer guards in Recurring/Budget,
  (9) dependent query failures collapsing into empty/partial planning views,
  and (10) unbounded planning histories/client-side interest aggregation;
- lifecycle restore symmetry is now complete locally: Gates `22` and `23`
  cover accounts/custom categories and generic transactions, while Gate `24`
  covers goals, reserve/interest events, recurring rules, budget periods and
  import profiles;
- Documents is always discoverable, uses bounded receipt reads, and exposes one
  shared on-device Capture -> Review -> Save flow; Reports is now an
  unconditional production destination backed by its bounded, auditable data
  contract. Moneiro AI is now an unconditional, provider-free read-only
  experience over its deterministic engine and five approved presets;
- raw ISO display remains in recurring, goals/savings, receipts and some
  reconciliation UI; Settings now implements the exact seven approved groups,
  links Help/support/legal resources and renders a truthful profile load
  error with retry;
- dead exports/temporary double casts and other unbounded reference/history
  reads remain cleanup work; the current three-entry Onboarding a11y baseline
  remains reproducible until Gate `37` proves otherwise;
- current Money/Today core, paginated ledgers/transactions/debt history,
  formulas, RLS, export/deletion, PWA guardrails, billing Test Mode, and locked
  Simple/Advanced invariants are preserved, not rebuilt.

Gate `20-b` closes the first two reconciled classes without changing a money
formula, entitlement, RLS policy, migration, route, or locale dictionary:

- Recurring and Budget now derive write visibility from the existing household
  role contract. Owner/admin/member retain their actions; a viewer retains the
  same data but receives no create/edit/status/allocation/archive/occurrence
  control. Recurring occurrence generation stays idle for a viewer.
- Rules, occurrences, categories, accounts needed by a writer, role, horizon,
  periods, profile and active-period progress failures now render a load error
  instead of an empty or partial result. Writer-only account/horizon failures
  do not incorrectly take down a viewer's complete read-only surface.
- The focused matrix passes 42 tests, including direct proof that the disabled
  horizon hook never calls occurrence generation. Full local proof passes 276
  Vitest files / 4,030 tests, 320 script tests, 33 a11y tests, build and bundle
  budgets, 3,879 Playwright tests and 28 CAPTCHA tests.
- Four 1440px in-memory captures (Recurring/Budget × owner/viewer) were
  reviewed outside the repository: owner action counts are 2/1, viewer counts
  are 0/0, and all four have zero horizontal overflow. The temporary harness
  was removed. The Docker daemon was unavailable, so no Supabase stack started;
  no remote service was contacted.

Gate `21` closes `F-11-10` without changing formulas, currencies, write
behavior, RLS, routes, entitlements, or any remote project:

- debt-rate, goal-reserve, savings-interest and savings-rate histories now use
  exact keyset RPC pages of 20 rows, backed by four purpose-built indexes;
  first-page and next-page failures remain distinct and no partial history is
  presented as complete;
- savings interest and goal/account reserve totals are computed across the
  complete active ledger by authenticated, membership-checked, `SECURITY
  INVOKER` summary RPCs. Exact decimal strings cross PostgREST unchanged and no
  total is derived from a loaded page;
- schedule and rate-change calculations wait for complete rate history, while
  explicit Load more/Retry controls keep every history reachable without
  infinite scroll;
- migration `20260824104812_planning_history_pagination_and_interest_totals`
  is the 46th repository migration. A fresh local stack passed 28 pgTAP files /
  1,037 assertions and 580 PostgREST assertions; the focused new migration
  passed 52 pgTAP assertions. Four independent 5,000-row histories traversed
  completely with no duplicate, summaries matched all 5,000 events, and
  `EXPLAIN` used each exact index with a 101-row sentinel stop. The rollback
  rehearsal removed every Gate 21 function/index at migration 45 and the full
  reset restored all 46 migrations;
- local application proof passes 279 Vitest files / 4,050 tests, 320 script
  tests, 33 a11y tests with exactly the three existing Onboarding `region`
  findings, build and every bundle budget, 456 focused Playwright tests, 3,879
  full Playwright tests, and 28 CAPTCHA tests. Supabase local was stopped before
  Playwright and no remote service was contacted.

Gate `22` completes the account/custom-category archive/restore pair without
changing balances, transactions, history, currencies, formulas, roles,
entitlements, routes, or any remote project:

- authenticated `SECURITY INVOKER` RPCs own all four lifecycle transitions;
  target-scoped guard context rejects direct archive-flag writes, while the
  existing active-account limit remains authoritative on account restore and
  system categories remain immutable;
- archived accounts are read-only except for Restore, and archived custom
  categories expose Restore instead of Archive. Errors are visible, the
  existing plan-limit dialog handles account restore, and successful mutations
  invalidate the same query contracts as their archive pair;
- migration `20260824120156_account_category_lifecycle` is the 47th repository
  migration. A fresh local stack passed 29 pgTAP files / 1,082 assertions and
  595 PostgREST assertions; the focused lifecycle suite passed 45 assertions.
  Exact indexed target locks were observed, rollback removed all Gate 22
  functions/triggers at migration 46, and a reset restored all 47 migrations
  with byte-deterministic generated types;
- the archived-account surface passed the focused 320/390/768/1440 browser
  matrix. Reviewed temporary captures at 320 and 1440 showed the archived
  badge and single Restore action, no Edit/Archive action, and no overflow;
  the captures and harness script were removed. Full application proof passes
  280 Vitest files / 4,055 tests, 320 script tests, 33 a11y tests, build and all
  bundle budgets, 3,903 Playwright tests with 705 contractual skips, and 28
  CAPTCHA tests. Supabase is stopped and no remote service was contacted.

Gate `23` completes the generic transaction archive/restore pair without
changing the transaction effect, balance arithmetic, currencies, formulas,
roles, entitlements, routes, parent-owned lifecycle, or any remote project:

- authenticated `SECURITY INVOKER` RPCs own both transitions, while a
  target-scoped trigger rejects direct archive-flag writes. Savings-interest,
  recurring-occurrence and other parent-owned transaction rows remain owned by
  their parent lifecycle and cannot be archived or restored generically;
- Money exposes a dedicated, bounded archived-history mode. Active rows retain
  Edit/Archive; archived rows expose Restore only. A transfer stays one
  transaction row, exact money strings cross PostgREST unchanged, and restore
  refuses archived source or destination accounts instead of creating an
  orphan or silently changing an effect;
- migration `20260824131506_transaction_lifecycle` is the 48th repository
  migration. A fresh local stack passed 30 pgTAP files / 1,143 assertions and
  628 PostgREST assertions; the focused lifecycle suite passed 60 assertions.
  `EXPLAIN` used the dedicated archived keyset index. Rollback to migration 47
  removed the Gate 23 functions/index, and a full reset restored all 48
  migrations with byte-deterministic generated types;
- reviewed temporary captures at 320 and 1440 showed the archived list and
  Restore-only rows without overflow. Full application proof passes 282
  Vitest files / 4,075 tests with 3 contractual skips, 320 script tests, 33
  a11y tests, build and all bundle budgets, 3,936 Playwright tests with 720
  contractual skips, and 28 CAPTCHA tests. Supabase is stopped and no remote
  service was contacted.

Gate `24` completes the remaining Planning and import-profile lifecycle pairs
without changing money, currencies, dates, formulas, entitlements, routes,
parent ownership or any remote project:

- twelve authenticated `SECURITY INVOKER` RPCs own Archive/Restore for goals,
  recurring rules, budget periods, reserve events, savings-interest events and
  statement-import profiles. Direct archive-state writes and edits to archived
  rows are refused. Goals and rules retain the exact prior status; legacy
  archived rows without provenance are deliberately non-restorable;
- restore refuses archived dependent accounts, duplicate active budget months,
  duplicate active profile names, invalid virtual-reserve totals and split
  interest-transaction legs. Interest legs transition atomically with their
  parent. Archived reserve/interest rows remain reachable through the existing
  bounded histories while summaries continue to count active rows only;
- migration `20260824140550_planning_lifecycle_consistency` is the 49th
  repository migration. A fresh stack passed 31 pgTAP files / 1,238 assertions,
  including 95 focused lifecycle assertions, plus 628 PostgREST assertions.
  All six target locks used their exact indexes. Rollback to migration 48
  removed both provenance columns, the ten newly introduced archive/restore
  surfaces and the history predicate change; reset restored all 49 migrations
  and generated types were byte-deterministic;
- reviewed temporary captures at 320 and 1440 showed one Restore action and no
  Edit/Archive action on an archived rule, with zero overflow and browser
  errors. Full application totals are recorded in the Gate 24 roadmap entry.
  Supabase was stopped before browser validation and no remote service was
  contacted.

Gate `25` hardens the existing Documents data layer without enabling paid OCR,
persisting a receipt image/raw OCR payload, widening a role, or contacting any
remote project:

- two authenticated `SECURITY INVOKER` RPCs page receipts and receipt audit
  events by complete keyset cursors. Both validate household/receipt
  composition, retain RLS as the authority, cap the requested page at 100, read
  one sentinel row, and deny anonymous/public execution;
- the receipt list uses pages of 100 with a 200-item client ceiling; detail
  history uses pages of 50. Duplicate rows are suppressed, initial and
  next-page failures are distinct, loaded rows survive a next-page failure,
  and explicit loading/error/retry/empty/not-found states replace partial or
  ambiguous presentation;
- existing owner/admin/member permissions remain writable and viewer remains
  read-only. The detail surface shows item and audit loading/error/empty states,
  bounded Load more history, and locale-formatted receipt/audit dates;
- migration `20260824150716_receipt_bounded_data_access` is the 50th repository
  migration. A fresh stack passed 32 pgTAP files / 1,259 assertions, including
  21 focused assertions, plus 667 PostgREST wire assertions. Exact active/all
  receipt and audit plans used their purpose-built indexes. Rollback to
  migration 49 removed every Gate 25 function/index, reset restored all 50
  migrations, and generated types were byte-identical;
- full application proof passes 286 Vitest files plus one skipped file, 4,123
  tests plus three contractual skips, 320 script tests, 33 a11y tests with the
  exact three existing Onboarding `region` findings, audit-baseline, build and
  all bundle budgets, 3,936 Playwright passes with 720 contractual skips, and
  28 CAPTCHA passes. Supabase was stopped before Playwright; no remote service,
  Production data, provider, secret, deploy, `master`, or protected `.claude`
  path was touched.

Gate `27` adds the Reports data architecture without adding a page, chart,
export, formula, FX conversion, entitlement, write capability, or remote action:

- three authenticated `SECURITY INVOKER` RPCs expose daily income/expense,
  spending by current category identity, and daily net worth. Every query is
  bounded to an inclusive maximum of 366 days, retains exact PostgreSQL numeric
  values as text, keeps pending/cleared provenance explicit where applicable,
  and returns one row per original currency instead of a false converted total;
- net worth reuses the exact signed account effect contract from
  `account_balances`, including both transfer legs and current active
  `include_in_net_worth` accounts. Account and effect counts make each series
  auditable. Report reads remain RLS-authoritative; anonymous/public execution
  is denied;
- migration `20260824180700_report_summary_contracts` is the 51st repository
  migration and adds two partial covering indexes. A fresh local stack passed
  33 pgTAP files / 1,289 assertions, including 30 focused assertions, plus 772
  PostgREST wire assertions. `EXPLAIN` used both exact report indexes. Rollback
  to migration 50 removed all three functions and both indexes; reset restored
  all 51 migrations; generated types were byte-identical;
- full application proof passes 289 Vitest files plus one skipped file, 4,142
  tests plus three contractual skips, 320 script tests, audit-baseline, build
  and every bundle budget, 3,962 Playwright passes with 724 contractual skips,
  and 28 CAPTCHA passes. Supabase was stopped before browser validation; no
  remote service, Production data, provider, secret, deploy, `master`, Reports
  UI, or protected `.claude` path was touched.

Gate `28` delivers the Reports experience without changing financial formulas,
RLS, migrations, entitlements, pricing, or any remote system:

- Simple and Advanced render the same exact per-currency source data. Simple
  provides the overview; Advanced adds bounded date/account/category/currency/
  status filters, an equal-length previous-period comparison, and an explicit
  owner-only spreadsheet export. Display mode changes presentation only;
- income, expense, category spending and net worth remain separated by original
  currency. Decimal strings are aggregated with exact integer arithmetic; no FX
  conversion, mixed-currency total, or spreadsheet formula is introduced;
- the workbook is created only after the owner clicks Export. Its four sheets
  are Summary, Cash Flow, Categories and Net Worth; dates/counts are typed while
  money is emitted as exact text, with frozen styled headers. The pinned
  `write-excel-file@4.1.1` dependency is dynamically imported only on export;
- loading, error/retry, empty, partial-data warning and viewer states are
  explicit. RO/EN and pseudo-RTL behavior is covered from 320 through 1440,
  and reviewed captures show no clipping or overflow. The historical
  transaction contract test was anchored to its immutable Gate commit so this
  gate's explicitly approved dependency cannot invalidate an unrelated proof;
- local application proof passes 294 Vitest files plus one skipped file, 4,163
  tests plus three contractual skips, 320 script tests, audit-baseline,
  typecheck, lint and the production build. Every fail-level bundle budget
  passes; total absolute JavaScript is 654.01 KiB and therefore records the
  warning-tier result rather than claiming an all-green bundle result. Full
  browser proof passes 3,980 Playwright tests with 778 contractual skips and 28
  CAPTCHA tests.

No Supabase instance, remote service, provider, secret, Production data,
deploy, `master`, or protected `.claude` path was touched.

Gate `29` adds the provider-free Moneiro AI explanation engine without adding
UI, a provider, SDK, secret, network request, mutation, financial formula or
remote action:

- the five approved questions cover Safe-to-Spend, overdue obligations, cash
  flow, budget progress and debt interest. The engine accepts only typed,
  already-computed product outputs and copies exact decimal strings without
  parsing, aggregation, conversion or reclassification;
- each ready answer exposes a deterministic explanation code, authoritative
  source id/route and explicit uncertainty. Multiple currencies remain separate,
  foreign/unconverted rows are disclosed, and a debt schedule stays labelled as
  an estimate. Missing, loading, error, offline or incomplete inputs fail closed
  with no fallback facts;
- the capability contract fixes provider/network/writes/financial calculations/
  suggestions to `none`, and actions are always empty. Structural tests forbid
  provider dependencies, environment/config reads, network/Supabase/mutation
  primitives and alternate money calculations;
- local proof passes 16 focused tests, lint, typecheck, 296 Vitest files plus one
  skipped / 4,179 tests plus three skips, 320 script tests, 33 a11y tests,
  audit-baseline and the production build. Every fail-level bundle budget passes
  with the existing 654.01 KiB absolute-total warning. Browser proof passes
  3,980 Playwright tests plus 778 contractual skips and 28 CAPTCHA tests.

No Supabase instance, remote service, provider, secret, Production data,
deploy, `master`, or protected `.claude` path was touched.

Gate `30` delivers the bounded Moneiro AI product surface without widening the
Gate 29 capability contract:

- `/app/ai` and its approved desktop/mobile navigation entries are now
  unconditional; the stale placeholder helper and build flag are removed;
- exactly five preset questions render the existing Safe-to-Spend, overdue,
  per-currency cash-flow, budget-progress and debt-schedule outputs. Every
  answer identifies and links its authoritative product source, preserves exact
  values and explicit uncertainty, and provides no free-form prompt, provider,
  advice, action or write control;
- missing, loading, failed, offline and incomplete sources remain explicit and
  fact-free. Safe-to-Spend and overdue adapters pass
  `generateOccurrences: false`, so this read-only page cannot create recurring
  occurrences and fails closed when the prepared horizon is incomplete;
- structural tests prove the absence of provider/network/client/secret and
  mutation primitives. The deterministic dev harness makes no Auth, Supabase
  or external request;
- local proof passes 39 focused tests, lint, typecheck, 298 Vitest files plus
  one skipped / 4,177 tests plus three skips, 320 script tests, 33 a11y tests,
  audit-baseline and the production build. All fail-level bundle budgets pass;
  total app JavaScript is 664.33 KiB and remains warning-tier. Full browser
  proof passes 3,994 Playwright tests plus 818 contractual skips and five real
  local CAPTCHA tests. Reviewed RO/EN/pseudo-RTL captures from 320 through 1440
  are free of clipping and overflow after correcting the preset-question grid.

No migration, database schema, remote service, provider, secret, Production
data, deploy, `master`, or protected `.claude` path changed.

Gate `31` completes the owner-locked Settings and Help experience without
adding a setting, account permission, legal assertion or payment behavior:

- Settings renders exactly seven ordered groups: Profile; Region & language;
  Simple/Advanced Mode; Plan & billing; Privacy & security; Help & support;
  Legal & about. Existing profile, region, mode, plan, session, export,
  deletion and install controls are reorganized without changing their
  authorization or behavior;
- Help is directly reachable from Settings. The verified support address is
  read from the existing canonical legal config, and Terms, Privacy and Refund
  remain links to their existing public pages. No duplicate legal copy,
  publication/effectiveness claim, new preference or support channel was
  created;
- a failed profile query now renders a generic error and retry action instead
  of a permanent loader. Underlying error details are not exposed; genuine
  pending/no-data states retain the loader;
- the Help page adds only factual support-safety and accessibility guidance.
  Deterministic dev previews make no Auth, Supabase, billing or external
  request. Reviewed RO/EN/pseudo-RTL captures at 320, 390, 768, 1024 and 1440
  show no clipping or horizontal overflow;
- the first targeted browser run exposed a deterministic missing-h1 defect in
  the error preview. The shared Settings header was added and the affected six
  focused tests plus the browser matrix were rerun successfully; this was not
  flaky and no retry was hidden. Final local proof passes 31 focused tests,
  lint, typecheck, 301 Vitest files plus one skipped / 4,185 tests plus three
  skips, 320 script tests, 33 a11y tests with exactly the three existing
  Onboarding findings, audit-baseline and the production build. Every
  fail-level bundle budget passes; total app JavaScript is 667.88 KiB and the
  +15.6% relative result is warning-tier. Full browser proof passes 4,005
  Playwright tests plus 843 contractual skips and five real local CAPTCHA
  tests. The local CAPTCHA config was restored and Supabase was stopped.

No migration, database schema, remote service, provider, secret, Production
data, payment, deploy, `master`, or protected `.claude` path changed.

Gate `32` closes the app-wide truthful-state matrix without changing financial
logic, authorization, query bounds or route topology:

- Today, Money, all Plans tabs, Reports and Moneiro AI distinguish loading,
  successful empty data and failed reads, with a real retry for each
  recoverable source. Documents was audited and already has retryable context
  failures while preserving the receipt list;
- cached Today accounts/recent rows, Money accounts/loaded pages and report
  output remain visible beside a retryable warning after background or
  next-page failure. Failed dependencies no longer render false zero, empty or
  not-found claims;
- AI remains deterministic, provider-free and read-only. Its retry never
  enables occurrence generation and missing/loading/error/offline/incomplete
  sources still produce no facts;
- the existing global `*` `NotFoundPage` and detail not-found branches were
  audited. Gate `32` does not alter disclosure or navigation; the full
  deep-link/refresh/back/404 matrix remains Gate `33`;
- final local proof passes 211 focused tests, lint, typecheck, 302 Vitest files
  plus one skipped / 4,200 tests plus three contractual skips, 320 script
  tests, 33 a11y tests with exactly the three known Onboarding findings,
  audit-baseline and a 2,592-module production build. Every fail-level bundle
  budget passes; total app JavaScript is 668.90 KiB and +15.8% is warning-tier.
  Full browser proof passes 4,005 Playwright tests plus 843 contractual skips
  and five real local CAPTCHA tests. Reviewed 320/390/768/1440 state captures
  have no clipping or horizontal overflow;
- the first full Vitest pass identified one deterministic stale hook-shape
  assertion after the intentional retry fields were added. It was corrected
  and the focused/full suites then passed; no flaky classification or hidden
  retry was used. The first CAPTCHA invocation stopped at its Docker-off
  preflight before testing; with Docker available, the suite ran once and
  passed. Configuration was restored, Supabase stopped and zero containers
  remained.

The initial targeted Playwright attempt reused a lingering development server
instead of the isolated test build. The network guard blocked its non-placeholder
Supabase requests; no external request succeeded. After stopping that server,
the isolated targeted run passed 372 tests with 90 contractual skips, followed
by the full green suite above. This environment correction is not hidden retry
or flaky-test evidence. The final 320/1440 visual check also covers Reports
loading/empty and global not-found, in addition to the error/retry captures.

No migration, database schema, financial module, provider, secret, remote
service, Production data, payment, deploy, `master`, or protected `.claude`
path changed. Gate `32` is `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`; Gate `33`
is next and has not started.

## Production candidate

- Organization: `Moneiro Production`
- Project: `moneiro-prod`
- Project ref: `ociywxvfqklyvzqlpeab`
- Region: `eu-central-1` (Frankfurt)
- Plan/compute: Free/Nano; status last audited `ACTIVE_HEALTHY`
- Spend Cap active; PITR disabled; automatic backups and Leaked Password
  Protection unavailable on Free
- Migration state at the 2026-08-23 read-only audit: 38 remote migrations. They
  remain an exact ordered prefix; Track A now contains 51 repository migrations.
- Pending migrations, in order:
  1. `20260819140812_ledger_keyset_pagination`
  2. `20260819175349_emergency_fund_essential_spend_summary`
  3. `20260819215044_transactions_keyset_pagination`
  4. `20260820150412_transaction_search`
  5. `20260820183500_rpc_money_text_contract`
  6. `20260821154425_debt_payments_keyset_pagination`
  7. `20260821215621_debt_payment_restore_and_line_lifecycle`
  8. `20260824104812_planning_history_pagination_and_interest_totals`
  9. `20260824120156_account_category_lifecycle`
  10. `20260824131506_transaction_lifecycle`
  11. `20260824140550_planning_lifecycle_consistency`
  12. `20260824150716_receipt_bounded_data_access`
  13. `20260824180700_report_summary_contracts`
- Deployed non-billing Edge Functions: `fx-rates`, `export-household`,
  `account-deletion-status`, `delete-account`
- Current custom Edge Function secret names, re-audited without values:
  `MONEIRO_ALLOWED_ORIGINS`, `MONEIRO_APP_VERSION`,
  `MONEIRO_DELETION_TOMBSTONE_SECRET`; no unexpected custom name was present.
- Zero application rows, Auth users, Storage buckets, and Storage objects at
  the 2026-08-23 audit
- GitHub Environment `production` points to `moneiro-prod`; its publishable key
  belongs to the same project, CAPTCHA frontend variables are coherent, and
  only `master` is allowed by the environment branch policy
- Four deployed non-billing functions are `ACTIVE`, `verify_jwt=true`, and
  source-identical to the repository after LF normalization. Billing functions
  and the local-only FX helper are absent as intended.
- Authenticated Auth evidence confirms signup enabled, email confirmation
  required, email as the only enabled provider, custom SMTP enabled, server-side
  Cloudflare Turnstile CAPTCHA enabled, and exactly the Production site URL plus
  the verify-email and reset-password redirects. The password policy remains a
  minimum of 8 characters with no required character classes. Leaked Password
  Protection remains disabled and unavailable on Free.
- During the first authenticated audit, browser accessibility output surfaced
  the populated CAPTCHA-secret field without a Reveal action. No value was
  copied, retained, or entered into the repository. Gate 14-b-b.1 stopped the
  audit and the owner personally rotated the `moneiro-prod-auth` Turnstile
  secret, transferred the new value directly into `moneiro-prod`, and saved it.
  Cloudflare audit evidence confirms the rotation; Supabase reload evidence
  confirms CAPTCHA remains enabled with Turnstile. The public site key,
  hostname, widget mode, pre-clearance, SMTP, redirects, signup, confirmation,
  and password policy remain unchanged. At the documentation checkpoint, the
  old key is in Cloudflare's standard automatic two-hour overlap window; its
  later automatic revocation has not been independently observed by this gate.
- Cloudflare history contains only the successful `prelaunch-validation`
  preview; `moneiro.app` and `www.moneiro.app` remain maintenance/503. Sentry
  production variables are absent and Sentry remains disabled; billing Edge
  Functions and Live billing configuration are absent.

The owner cannot fund Pro currently. Gate 15-b is
`AWAITING_OWNER / DEFERRED_UNTIL_PRO`; no Production migration apply is
authorized. Public launch, any external beta, real users, and Live billing
remain blocked. Sentry remains disabled and invite-only remains unresolved.
Pro, automatic backups, and Leaked Password Protection are mandatory before
launch.

This is **Track B — Production Launch**. Gate `15-b` remains
`AWAITING_OWNER / DEFERRED_UNTIL_PRO`; Gates `16–19`, external beta, public
deploy/DNS, Sentry Production, OCR paid services, legal effectiveness, Live
billing, real users/data and every remote mutation remain blocked even while
Track A proceeds.

## Development project and open finding

`moneiro-dev` is separate and has 38 migration-history entries. It is not schema
or rehearsal authority. `F-14-a-1` remains OPEN, non-production, non-blocking:
`public.unconfirm_statement_match(uuid)` has an unrecorded additional
`ri.is_archived = false` predicate. Any repair requires a separate gate. Gate
15-a used fresh/throwaway databases built only from repository migrations and
did not use `moneiro-dev` as authority.

## Gate 15-a rehearsal result

- Tooling: Supabase CLI `2.111.0`; Docker client/server `29.6.2`.
- Fresh path: all 45 migrations applied in 54.118 s; 38 public tables plus 5
  views; migration order exact.
- Upgrade path: exact 38-migration prefix, then seven migrations applied in
  order to 112,009 synthetic transactions, 3 debt payments, and representative
  statement/reconciliation rows. Per-migration wall times were 3.616, 3.296,
  3.456, 7.316, 3.365, 3.322, and 3.398 seconds.
- Every ID/state/money invariant matched; generated search columns had zero
  mismatches; the four intended indexes, lifecycle trigger, grants, and RLS
  properties were present. The 7.316 s generated-column migration is the only
  measured table-rewrite hotspot.
- Fresh and upgraded database validation each passed 27 pgTAP files / 985
  tests and 459 PostgREST wire assertions. Type generation was deterministic
  and `database.types.ts` remained byte-identical. DB lint reported only the
  same pre-existing warnings from the first 38 migrations.
- Local rollback rebuilt migration 38 in 51.087 s and restored the exact
  checkpoint in 5.565 s. This does not prove or replace a remote Free-plan
  backup.
- App validation passed: lint, typecheck, 275 test files / 4,004 tests (3 Live
  tests intentionally skipped), 320 script tests, audit baseline, build, and
  bundle budgets. Gate 15-a recommendation: **GO technically for a separately
  owner-authorized Gate 15-b**, subject to its Production preconditions.

## Protected invariants

- One writer at a time; Codex and Claude never edit concurrently.
- Never touch the pre-existing
  `.claude/scheduled_tasks.lock.stale-20260727-205345.bak` path.
- No secret values or credential transfer between environments.
- No Production mutation, migration, deploy, provider, billing, DNS, legal, or
  user/data action without its explicit owner gate.
- Production migration apply and rollback authority remain owner-only.
- GitHub Actions billing is `DEFERRED_UNTIL_FINAL_LAUNCH_FUNDING`. Do not rerun
  failed Gate 22 workflows, dispatch workflows, merge/rebase/force-push, or
  update `master` during local completion. Each local gate receives the exact
  classification `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`; accumulated remote
  proof belongs only to `FINAL-REMOTE-VALIDATION` after owner funding.

## Update rule

This file is a replaceable current-state snapshot, not an append-only history.
Update it only at an authorized handoff checkpoint. Historical evidence belongs
in [`launch-roadmap.md`](./launch-roadmap.md); owner decisions belong in
[`owner-decisions.md`](./owner-decisions.md).
