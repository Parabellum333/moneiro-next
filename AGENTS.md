# Moneiro agent operating contract

This root contract applies to every agent working in this repository. It is an
operating boundary, not permission to widen the active gate.

## Canonical sources

Use sources in this order when they disagree:

1. real Git and working-tree state;
2. `AGENTS.md`;
3. [`docs/agent-handoff.md`](docs/agent-handoff.md);
4. [`docs/gate-queue.md`](docs/gate-queue.md);
5. [`docs/owner-decisions.md`](docs/owner-decisions.md);
6. domain documentation;
7. historical reports and conversation memory.

Remote state must be verified through a read-only remote interface.
Documentation alone is not evidence of current remote state.

## Session startup

Before editing or mutating anything, report and reconcile:

- branch, HEAD, subject, and the existing `origin` tracking ref without an
  implicit fetch;
- full status including all untracked paths, staged diff, tracked diff, and
  whitespace check;
- Docker containers in any state and local Supabase state;
- the active queue entry, its exact scope, allowed mutations, stop conditions,
  and protected paths;
- latest CI and E2E state for the relevant exact SHA.

Read this file, the handoff, queue, and owner-decision registry before acting.
If state cannot be reconciled safely, stop before editing.

## One writer

- Exactly one writer may operate at a time. Codex and Claude never edit,
  stage, or run stateful local infrastructure simultaneously.
- Read-only analysis may run concurrently only when it cannot contend with
  Docker, Supabase, Playwright, Git staging, or working-tree edits.
- Inspect and classify every existing diff before editing. Preserve unrelated
  user work and stop when scope cannot be separated safely.

## Gate states

Valid states are `PLANNED`, `AUTHORIZED_AUTO`, `AUTHORIZED_OWNER`,
`IN_PROGRESS`, `AWAITING_OWNER`, `BLOCKED`, and `COMPLETE`. At most one gate may
be `IN_PROGRESS`. Authorization applies only to the stated gate and scope.

## GREEN/YELLOW/RED

### GREEN — execute automatically

- read-only audits and repository inspection;
- local file changes in the exact authorized set;
- temporary files outside the repository;
- explicitly authorized local Docker/Supabase rehearsal;
- tests and preview;
- literal staging, exact authorized commits, normal push, and CI/E2E monitoring;
- fixes to agent-authored files within the exact scope;
- continuation to the next gate already authorized by the active batch.

### YELLOW — stop the active batch and report

- unexpected tracked or untracked file;
- need for a path outside the authorized scope;
- an existing instruction file with an irreconcilable conflict;
- a new security finding;
- unexpected remote data, user, function, or secret name;
- migration failure or schema/type drift;
- test flaky or retry;
- CI/E2E failure, cancellation, or timeout;
- a protected file requiring modification;
- snapshot or baseline regeneration;
- materially different cost or provider state;
- unknown or ambiguous authorization.

### RED — never execute without a new explicit owner gate

- payment, subscription, or billing mutation;
- password, card, or 3DS entry;
- reading, setting, rotating, or deleting secret values;
- production SQL or production migration apply;
- any Supabase remote mutation;
- Edge Function deploy or delete;
- Auth, SMTP, or CAPTCHA mutation;
- GitHub Environment mutation;
- Cloudflare or DNS mutation;
- frontend production deploy;
- Lemon Squeezy mutation or Live activation;
- Sentry mutation or event submission;
- real user or real data creation;
- destructive operation or project delete/recreate;
- legal approval or publication.

## Git

- Stage literal file paths only. Never use `git add .`, `git add -A`,
  `git add --all`, a wildcard, a directory, or command substitution.
- No amend, rebase, force push, history rewrite, unapproved tag, or unapproved
  branch. Do not change user Git configuration.
- Never stage preview output, `dist`, test results, `.env*`, `supabase/.temp`,
  or `.claude` content.
- Verify the staged set and cached whitespace check before every commit. Commit
  only the exact authorized subject and shape.

## Validation

- Run stateful or resource-contending validation sequentially. Supabase and
  Playwright never run concurrently.
- Record exact commands, exit codes, test totals, skips, and limitations.
- Zero hidden retries and zero hidden flaky classification. A retry/flaky is a
  YELLOW result even if a later attempt passes.
- CI and E2E evidence must match the committed SHA, branch, event, and attempt.
- Never regenerate a baseline, snapshot, types file, or fixture without explicit
  gate authorization.

## Supabase

- Discover the pinned CLI's command and flag syntax through `--help`; do not
  rely on memory.
- Keep local and remote operations strictly separated. Local rehearsal commands
  must be explicitly local and must not contain a project ref, linked mode, or a
  remote connection.
- Create migration files only through the Supabase CLI. Never hand-invent a
  migration filename.
- The rehearsal authority is a fresh database built solely from repository
  migrations. `moneiro-dev` is not schema or rehearsal authority.
- At the last accepted audit, `moneiro-prod` is a Free/Nano Production
  candidate with 38 of 45 migrations and zero users/application/Storage data.
- No remote mutation is allowed without a separately authorized owner gate and
  an owner-controlled token/credential step. Production apply is never inferred
  from a successful local rehearsal.

## Secrets

Secret names may be inventoried when the gate permits it. Never request, read,
print, compare, copy, store, or move secret values, hashes, previews, tokens,
passwords, private keys, credential-bearing URLs, service-role keys, card data,
or billing data. Never copy credentials between environments.

## Gate completion

A gate is complete only when exact scope is satisfied, validation is green, the
authorized commit/push (if any) succeeds, exact-SHA CI and E2E are successful,
the final working state is clean except for explicitly protected pre-existing
paths, and the canonical report plus handoff/queue updates are complete.

Supporting sources: [`docs/agent-handoff.md`](docs/agent-handoff.md),
[`docs/gate-queue.md`](docs/gate-queue.md),
[`docs/owner-decisions.md`](docs/owner-decisions.md),
[`docs/launch-roadmap.md`](docs/launch-roadmap.md),
[`docs/security.md`](docs/security.md), and
[`docs/deploy-runbook.md`](docs/deploy-runbook.md).

## Resume command

“Continuă Moneiro de la următorul gate permis.”
