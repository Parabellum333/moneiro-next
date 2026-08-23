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
- Autopilot-installation baseline parent: `f6898f02416b6bccb0809e38db5aefcf6827566c`
  (`docs(release): reconcile production project provenance`). This is not a
  permanent HEAD; always derive the current one from Git.

Gates 1–13 and Gate 14-a are closed. The active ordering and authorization are
maintained in the queue.

## Production candidate

- Organization: `Moneiro Production`
- Project: `moneiro-prod`
- Project ref: `ociywxvfqklyvzqlpeab`
- Region: `eu-central-1` (Frankfurt)
- Plan/compute: Free/Nano; status last audited `ACTIVE_HEALTHY`
- Spend Cap active; PITR disabled; automatic backups and Leaked Password
  Protection unavailable on Free
- Migration state at the last read-only audit: 38 remote migrations, an exact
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
- Custom secret names only: `MONEIRO_ALLOWED_ORIGINS`, `MONEIRO_APP_VERSION`,
  `MONEIRO_DELETION_TOMBSTONE_SECRET`
- Zero application rows, Auth users, Storage buckets, and Storage objects at
  the last accepted audit
- Auth, custom SMTP, and Cloudflare Turnstile were configured in Etapa 12B
- GitHub Environment `production` targeted `moneiro-prod` at the last audit
- No public Production frontend deployment; the public surface remains behind
  maintenance/503

The owner cannot fund Pro currently. Public launch, any external beta, real
users, and Live billing remain blocked. Pro, automatic backups, and Leaked
Password Protection are mandatory before launch.

## Development project and open finding

`moneiro-dev` is separate and has 38 migration-history entries. It is not schema
or rehearsal authority. `F-14-a-1` remains OPEN, non-production, non-blocking:
`public.unconfirm_statement_match(uuid)` has an unrecorded additional
`ri.is_archived = false` predicate. Any repair requires a separate gate. Gate
15-a must rehearse against a fresh/throwaway database built only from the 45
repository migrations.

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
