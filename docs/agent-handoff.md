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
The active ordering and authorization are maintained in the queue.

## Production candidate

- Organization: `Moneiro Production`
- Project: `moneiro-prod`
- Project ref: `ociywxvfqklyvzqlpeab`
- Region: `eu-central-1` (Frankfurt)
- Plan/compute: Free/Nano; status last audited `ACTIVE_HEALTHY`
- Spend Cap active; PITR disabled; automatic backups and Leaked Password
  Protection unavailable on Free
- Migration state at the 2026-08-23 read-only audit: 38 remote migrations, an exact
  ordered prefix of 45 repository migrations
- Pending migrations, in order:
  1. `20260819140812_ledger_keyset_pagination`
  2. `20260819175349_emergency_fund_essential_spend_summary`
  3. `20260819215044_transactions_keyset_pagination`
  4. `20260820150412_transaction_search`
  5. `20260820183500_rpc_money_text_contract`
  6. `20260821154425_debt_payments_keyset_pagination`
  7. `20260821215621_debt_payment_restore_and_line_lifecycle`
- Deployed non-billing Edge Functions: `fx-rates`, `export-household`,
  `account-deletion-status`, `delete-account`
- Historical custom secret names only: `MONEIRO_ALLOWED_ORIGINS`,
  `MONEIRO_APP_VERSION`, `MONEIRO_DELETION_TOMBSTONE_SECRET`. Current names
  could not be re-read without an authenticated dashboard/CLI session and are
  therefore `UNKNOWN`, not re-asserted as current.
- Zero application rows, Auth users, Storage buckets, and Storage objects at
  the 2026-08-23 audit
- GitHub Environment `production` points to `moneiro-prod`; its publishable key
  belongs to the same project, CAPTCHA frontend variables are coherent, and
  only `master` is allowed by the environment branch policy
- Four deployed non-billing functions are `ACTIVE`, `verify_jwt=true`, and
  source-identical to the repository after LF normalization. Billing functions
  and the local-only FX helper are absent as intended.
- Public Auth evidence confirms signup enabled, email confirmation required,
  and email as the only enabled provider. Dashboard-only SMTP, CAPTCHA,
  redirect, password-policy, and current secret-name fields remain `UNKNOWN`.
- Cloudflare history contains only the successful `prelaunch-validation`
  preview; `moneiro.app` and `www.moneiro.app` remain maintenance/503. Sentry
  production variables are absent and Sentry remains disabled; billing Edge
  Functions and Live billing configuration are absent.

The owner cannot fund Pro currently. Public launch, any external beta, real
users, and Live billing remain blocked. Pro, automatic backups, and Leaked
Password Protection are mandatory before launch.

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

## Update rule

This file is a replaceable current-state snapshot, not an append-only history.
Update it only at an authorized handoff checkpoint. Historical evidence belongs
in [`launch-roadmap.md`](./launch-roadmap.md); owner decisions belong in
[`owner-decisions.md`](./owner-decisions.md).
